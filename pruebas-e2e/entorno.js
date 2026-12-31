// Levanta PostgreSQL y Mosquitto en contenedores temporales y los servicios como
// procesos locales. Usa puertos propios y nunca toca los datos de desarrollo.
const { execFileSync, spawn } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const jwt = require("jsonwebtoken");
const { crearLector } = require("./lector-simulado");

const LECTOR = "lector-e2e";
const semilla = {
  nombre: "Tecnico", apellido: "Docente", cedula: "1100000007",
  correo: "tecnico@unl.edu.ec", clave: "Tecnico123",
};
const docker = (...args) => execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

async function esperar(descripcion, comprobar, plazo = 30000) {
  const limite = Date.now() + plazo;
  for (;;) {
    try { if (await comprobar()) return; } catch { /* todavía no responde */ }
    if (Date.now() > limite) throw new Error(`${descripcion} no respondió a tiempo`);
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}

// `dirAuth` nulo ejecuta el backend original, con el login incluido.
async function levantar({ dirBackend, dirAuth, base = 53000, frontend = "http://localhost:5173" }) {
  const sufijo = `labassist-e2e-${base}`;
  const temporal = fs.mkdtempSync(path.join(os.tmpdir(), "labassist-e2e-"));
  const [puertoApi, puertoAuth, puertoPg, puertoMqtt] = [base, base + 1, base + 2, base + 3];
  const correos = path.join(temporal, "correos.jsonl");
  const procesos = [];
  let lector;

  async function cerrar() {
    await lector?.cerrar();
    for (const p of procesos) p.kill();
    try { docker("rm", "-f", `${sufijo}-pg`, `${sufijo}-mqtt`); } catch { /* ya no existen */ }
    fs.rmSync(temporal, { recursive: true, force: true });
  }

  try {
    docker("run", "-d", "--rm", "--name", `${sufijo}-pg`, "--tmpfs", "/var/lib/postgresql/data",
      "-e", "POSTGRES_PASSWORD=e2e", "-p", `127.0.0.1:${puertoPg}:5432`, "postgres:16-alpine");
    docker("run", "-d", "--rm", "--name", `${sufijo}-mqtt`, "-p", `127.0.0.1:${puertoMqtt}:1883`,
      "eclipse-mosquitto:2", "sh", "-c",
      "printf 'listener 1883\\nallow_anonymous true\\n' > /tmp/m.conf && exec mosquitto -c /tmp/m.conf");
    await esperar("PostgreSQL", () => docker("exec", `${sufijo}-pg`, "psql", "-h", "127.0.0.1", "-U", "postgres", "-c", "select 1"));
    for (const nombre of ["labassist", "labassist_auth"]) {
      docker("exec", `${sufijo}-pg`, "createdb", "-h", "127.0.0.1", "-U", "postgres", nombre);
    }

    const claveLector = crypto.randomBytes(32).toString("hex");
    const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", {
      modulusLength: 2048,
      publicKeyEncoding: { type: "spki", format: "pem" },
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
    });
    const secreto = crypto.randomBytes(32).toString("hex");
    const interna = crypto.randomBytes(32).toString("hex");
    const bd = (nombre) => `postgresql://postgres:e2e@127.0.0.1:${puertoPg}/${nombre}`;
    const comun = {
      PATH: process.env.PATH, HOME: process.env.HOME, FRONTEND_URL: frontend, CORREOS_SIMULADOS: correos,
    };
    const gmail = { GMAIL_CLIENT_ID: "x", GMAIL_CLIENT_SECRET: "x", GMAIL_REFRESH_TOKEN: "x", GMAIL_SENDER: "labassist@unl.edu.ec" };
    const urlAuth = `http://127.0.0.1:${puertoAuth}`;
    const entornoBackend = {
      ...comun, PORT: puertoApi, DATABASE_URL: bd("labassist"), MQTT_URL: `mqtt://127.0.0.1:${puertoMqtt}`,
      MQTT_DEVICE_ID: LECTOR, BIOMETRIA_CLAVES_JSON: JSON.stringify({ [LECTOR]: claveLector }),
      BIOMETRIA_HMAC_PLANTILLA: "ab".repeat(32), BIOMETRIA_HMAC_ASOCIACION: "cd".repeat(32),
      ...Object.fromEntries(Object.entries(semilla).map(([k, v]) => [`SEED_TECNICO_${k.toUpperCase()}`, v])),
      ...(dirAuth
        ? { JWT_PUBLIC_KEY: Buffer.from(publicKey).toString("base64"), AUTH_URL: urlAuth, AUTH_INTERNAL_KEY: interna }
        : { JWT_SECRET: secreto, ...gmail }),
    };
    const entornoAuth = {
      ...comun, ...gmail, PORT: puertoAuth, DATABASE_URL: bd("labassist_auth"),
      JWT_PRIVATE_KEY: Buffer.from(privateKey).toString("base64"), AUTH_INTERNAL_KEY: interna,
    };
    const node = (cwd, env, ...args) => execFileSync(process.execPath, args, { cwd, env, encoding: "utf8" });
    function arrancar(nombre, cwd, env, ...args) {
      const p = spawn(process.execPath, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
      p.registro = "";
      for (const s of [p.stdout, p.stderr]) s.on("data", (d) => { p.registro += `[${nombre}] ${d}`; });
      procesos.push(p);
      return p;
    }
    const precarga = ["-r", path.join(__dirname, "gmail-simulado.js")];

    let auth;
    if (dirAuth) {
      node(dirAuth, entornoAuth, "src/database/migrate.js");
      auth = `${urlAuth}/api/v1`;
      arrancar("auth", dirAuth, entornoAuth, ...precarga, "src/server.js");
      await esperar("auth", async () => (await fetch(`${auth}/salud`)).ok);
    }
    node(dirBackend, entornoBackend, "src/database/migrate.js");
    node(dirBackend, entornoBackend, "src/database/seed-tecnico.js");
    const api = `http://127.0.0.1:${puertoApi}/api/v1`;
    arrancar("backend", dirBackend, entornoBackend, ...(dirAuth ? [] : precarga), "src/server.js");
    await esperar("backend", async () => (await fetch(`${api}/salud`)).ok);
    await esperar("suscripción MQTT", () => procesos.at(-1).registro.includes("MQTT biométrico suscrito"));

    lector = { id: LECTOR, ...await crearLector({ url: `mqtt://127.0.0.1:${puertoMqtt}`, id: LECTOR, clave: claveLector }) };
    const firmar = (id, extra) => dirAuth
      ? jwt.sign(extra, privateKey, { algorithm: "RS256", subject: String(id), expiresIn: "1h", issuer: "labassist-auth", audience: "labassist" })
      : jwt.sign({}, secreto, { subject: String(id), expiresIn: "1h" });
    return {
      api, auth, lector, firmar, correos, semilla, cerrar, procesos, bd, entornoBackend, entornoAuth,
      registro: () => procesos.map((p) => p.registro).join("\n"),
    };
  } catch (error) {
    const registro = procesos.map((p) => p.registro).join("\n");
    await cerrar();
    throw new Error(`${error.message}\n${registro}`, { cause: error });
  }
}

module.exports = { levantar, esperar };
