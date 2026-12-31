const express = require("express");
const jwt = require("jsonwebtoken");
const crypto = require("node:crypto");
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
const { manejarError } = require("../src/middlewares/error");
const { autenticar, soloTecnicoDocente } = require("../src/middlewares/autenticar");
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

const mensajeToken = "Se requiere un token de acceso válido";

(hayBase ? describe : describe.skip)("Autorización con JWT", () => {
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

  // Rutas de prueba que usan los mismos middlewares que la API.
  const crearAppProtegida = () => {
    const protegida = express();
    protegida.get(
      "/protegida",
      autenticar,
      (req, res) => res.status(200).json({ ok: true, data: { usuario: req.usuario } })
    );
    protegida.get(
      "/administrativa",
      autenticar,
      soloTecnicoDocente,
      (req, res) => res.status(200).json({ ok: true })
    );
    protegida.use(manejarError);
    return protegida;
  };

  it("responde 401 sin token", async () => {
    const res = await request(crearAppProtegida()).get("/protegida");

    expect(res.status).toBe(401);
    expect(res.body.error.mensaje).toBe(mensajeToken);
  });

  it("responde 401 con un token inválido", async () => {
    const res = await request(crearAppProtegida())
      .get("/protegida")
      .set("Authorization", "Bearer no-es-un-jwt");

    expect(res.status).toBe(401);
    expect(res.body.error.mensaje).toBe(mensajeToken);
  });

  it("rechaza tokens de otro emisor, vencidos o con otro algoritmo", async () => {
    const ajena = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey;
    const falsos = {
      "otra clave": firmarToken(idTecnico, { clave: ajena }),
      "otro emisor": firmarToken(idTecnico, { jwt: { issuer: "otro" } }),
      "otra audiencia": firmarToken(idTecnico, { jwt: { audience: "otra" } }),
      vencido: firmarToken(idTecnico, { jwt: { expiresIn: -10 } }),
      "HS256 con la clave pública": (() => {
        const parte = (dato) => Buffer.from(JSON.stringify(dato)).toString("base64url");
        const cuerpo = `${parte({ alg: "HS256", typ: "JWT" })}.${parte({
          sub: String(idTecnico), iss: "labassist-auth", aud: "labassist", exp: Math.floor(Date.now() / 1000) + 60,
        })}`;
        return `${cuerpo}.${crypto.createHmac("sha256", process.env.JWT_PUBLIC_KEY).update(cuerpo).digest("base64url")}`;
      })(),
      "sin firma": jwt.sign({ sub: String(idTecnico), iss: "labassist-auth", aud: "labassist" }, "", { algorithm: "none" }),
    };
    for (const [caso, token] of Object.entries(falsos)) {
      const res = await request(crearAppProtegida())
        .get("/protegida")
        .set("Authorization", `Bearer ${token}`);
      expect([caso, res.status, res.body.error?.mensaje]).toEqual([caso, 401, mensajeToken]);
    }
  });

  it("devuelve el usuario autenticado con su tipo", async () => {
    const res = await request(crearAppProtegida())
      .get("/protegida")
      .set("Authorization", `Bearer ${tokenEstudiante}`);

    expect(res.status).toBe(200);
    expect(res.body.data.usuario).toMatchObject({
      id: idEstudiante,
      correo: registroEstudiante.correo,
      tipo: "ESTUDIANTE",
    });
    expect(JSON.stringify(res.body)).not.toContain("clave");
    expect(JSON.stringify(res.body)).not.toContain("huella");
  });

  it("responde 403 cuando un estudiante usa una ruta administrativa", async () => {
    const res = await request(crearAppProtegida())
      .get("/administrativa")
      .set("Authorization", `Bearer ${tokenEstudiante}`);

    expect(res.status).toBe(403);
    expect(res.body.error.codigo).toBe("PROHIBIDO");
  });

  it("permite el acceso al Técnico Docente", async () => {
    const res = await request(crearAppProtegida())
      .get("/administrativa")
      .set("Authorization", `Bearer ${tokenTecnico}`);

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
  });

  it("responde 401 si el usuario fue eliminado, aunque el token siga vigente", async () => {
    await pool.query("DELETE FROM usuario WHERE id = $1", [idEstudiante]);

    const res = await request(crearAppProtegida())
      .get("/protegida")
      .set("Authorization", `Bearer ${tokenEstudiante}`);

    expect(res.status).toBe(401);
    expect(res.body.error.mensaje).toBe(mensajeToken);
  });
});
