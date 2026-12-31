// Comprueba lo que solo ocurre con los servicios separados: cortes de auth,
// migración de cuentas desde la versión anterior y reconciliación.
//   node fallos.js --monolito RUTA_BACKEND_ANTERIOR
const assert = require("node:assert/strict");
const { execFileSync, spawn } = require("node:child_process");
const path = require("node:path");
const { parseArgs } = require("node:util");
const { levantar, esperar } = require("./entorno");

const { values } = parseArgs({ options: { monolito: { type: "string" }, puerto: { type: "string", default: "53300" } } });
const apps = path.join(__dirname, "..", "apps");
const dirAuth = path.join(apps, "auth");
const dirBackend = path.join(apps, "backend");
const ok = (texto) => console.log(`✓ ${texto}`);

async function pedir(metodo, url, { token, cuerpo } = {}) {
  const r = await fetch(url, {
    method: metodo,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: cuerpo && JSON.stringify(cuerpo),
  });
  return { status: r.status, body: await r.json(), headers: r.headers };
}

async function cortes(puerto) {
  const e = await levantar({ dirBackend, dirAuth, base: puerto });
  let auth2;
  try {
    const entrar = () => pedir("POST", `${e.auth}/auth/login`, { cuerpo: { correo: e.semilla.correo, contrasena: e.semilla.clave } });
    const { token } = (await entrar()).body.data;
    const eva = {
      nombre: "Eva", apellido: "Lara", cedula: "1000000016", correo: "eva.lara@unl.edu.ec",
      contrasena: "Segura123", confirmar_contrasena: "Segura123",
    };
    const urlAuth = e.auth.replace("/api/v1", "");
    assert.equal((await pedir("GET", `${urlAuth}/interno/v1/cuentas`)).status, 401);
    assert.equal((await pedir("GET", `${urlAuth}/interno/v1/cuentas`, { token })).status, 401);
    ok("la API interna rechaza peticiones sin clave y con token de usuario");
    const cors = async (url, origen) => (await fetch(url, { headers: { Origin: origen } })).headers.get("access-control-allow-origin");
    assert.equal(await cors(`${e.auth}/salud`, "https://otro.example"), "http://localhost:5173");
    ok("CORS solo autoriza el frontend");

    const auth = e.procesos[0];
    const cerrado = new Promise((resolve) => auth.once("exit", resolve));
    auth.kill();
    await cerrado;
    assert.equal((await pedir("GET", `${e.api}/usuarios/me`, { token })).status, 200);
    assert.equal((await pedir("GET", `${e.api}/laboratorios`, { token })).status, 200);
    ok("con auth caído, una sesión abierta sigue funcionando");
    const alta = await pedir("POST", `${e.api}/usuarios`, { token, cuerpo: eva });
    assert.deepEqual([alta.status, alta.body.error.codigo], [503, "AUTH_NO_DISPONIBLE"]);
    assert.equal((await pedir("GET", `${e.api}/usuarios?busqueda=eva`, { token })).body.data.total, 0);
    ok("con auth caído, el alta responde 503 y no deja un usuario a medias");

    auth2 = spawn(process.execPath, ["src/server.js"], { cwd: dirAuth, env: e.entornoAuth, stdio: "ignore" });
    await esperar("auth reiniciado", async () => (await fetch(`${e.auth}/salud`)).ok);
    assert.equal((await pedir("POST", `${e.api}/usuarios`, { token, cuerpo: eva })).status, 201);
    assert.equal((await entrar()).status, 200);
    ok("al volver auth, el mismo alta y el login funcionan");
  } finally {
    auth2?.kill();
    await e.cerrar();
  }
}

async function migracion(puerto) {
  // La versión anterior crea los datos en su única base; después se actualiza.
  const e = await levantar({ dirBackend: path.resolve(values.monolito), dirAuth: null, base: puerto });
  const procesos = [];
  try {
    const entrar = (url, correo, contrasena) => pedir("POST", `${url}/auth/login`, { cuerpo: { correo, contrasena } });
    const viejo = (await entrar(e.api, e.semilla.correo, e.semilla.clave)).body.data;
    await pedir("POST", `${e.api}/usuarios`, { token: viejo.token, cuerpo: {
      nombre: "Rosa", apellido: "Vega", cedula: "1000000008", correo: "rosa.vega@unl.edu.ec",
      contrasena: "Segura123", confirmar_contrasena: "Segura123",
    } });
    const parada = new Promise((resolve) => e.procesos[0].once("exit", resolve));
    e.procesos[0].kill();
    await parada;

    const claves = Object.fromEntries(execFileSync(process.execPath, ["src/generar-claves.js"], { cwd: dirAuth, encoding: "utf8" })
      .trim().split("\n").map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
    const urlAuth = `http://127.0.0.1:${puerto + 1}`;
    const envAuth = { ...e.entornoAuth, JWT_PRIVATE_KEY: claves.JWT_PRIVATE_KEY, AUTH_INTERNAL_KEY: claves.AUTH_INTERNAL_KEY };
    const envApi = { ...e.entornoBackend, AUTH_URL: urlAuth, JWT_PUBLIC_KEY: claves.JWT_PUBLIC_KEY, AUTH_INTERNAL_KEY: claves.AUTH_INTERNAL_KEY };
    delete envApi.JWT_SECRET;
    const correr = (cwd, env, archivo) => execFileSync(process.execPath, [archivo], { cwd, env, encoding: "utf8" });
    const arrancar = (cwd, env) => procesos.push(spawn(process.execPath, ["src/server.js"], { cwd, env, stdio: "ignore" }));
    correr(dirAuth, envAuth, "src/database/migrate.js");
    const envImportar = { ...envAuth, ORIGEN_DATABASE_URL: envApi.DATABASE_URL };
    assert.match(correr(dirAuth, envImportar, "src/database/importar-cuentas.js"), /origen: 2\. Importadas ahora: 2/);
    assert.match(correr(dirBackend, envApi, "src/database/migrate.js"), /016_reserva_sin_cuenta/);
    assert.match(correr(dirAuth, envImportar, "src/database/importar-cuentas.js"), /Importadas ahora: 0/);
    arrancar(dirAuth, envAuth);
    arrancar(dirBackend, envApi);
    const auth = `${urlAuth}/api/v1`;
    await esperar("servicios nuevos", async () => (await fetch(`${auth}/salud`)).ok && (await fetch(`${e.api}/salud`)).ok);

    const nuevo = (await entrar(auth, e.semilla.correo, e.semilla.clave)).body.data;
    assert.equal(nuevo.usuario.id, viejo.usuario.id);
    assert.equal((await entrar(auth, "rosa.vega@unl.edu.ec", "Segura123")).status, 200);
    assert.equal((await pedir("GET", `${e.api}/usuarios`, { token: nuevo.token })).body.data.total, 2);
    ok("tras migrar, las mismas contraseñas e ID funcionan en el servicio nuevo");
    assert.equal((await pedir("GET", `${e.api}/usuarios/me`, { token: viejo.token })).status, 401);
    ok("los tokens anteriores dejan de valer (hay que volver a entrar)");
    const informe = correr(dirBackend, envApi, "src/database/reconciliar-cuentas.js");
    assert.equal(informe.match(/: ninguna/g)?.length, 3, informe);
    ok("la reconciliación no encuentra diferencias");
  } finally {
    procesos.forEach((p) => p.kill());
    await e.cerrar();
  }
}

const base = Number(values.puerto);
Promise.all([cortes(base), values.monolito ? migracion(base + 10) : null]).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
