// Recorre la interfaz con Chrome, usando el lector y el correo simulados.
//   node interfaz.js [--monolito RUTA_APPS_ANTERIOR] [--capturas CARPETA]
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { parseArgs } = require("node:util");
const { chromium } = require("playwright-core");
const { levantar } = require("./entorno");

const { values } = parseArgs({ options: {
  monolito: { type: "string" }, capturas: { type: "string" }, puerto: { type: "string", default: "53400" },
} });
const pausa = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function servir(dir, puerto) {
  const tipos = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html" };
  const servidor = http.createServer((req, res) => {
    const pedido = path.join(dir, path.normalize(new URL(req.url, "http://x").pathname));
    const archivo = fs.existsSync(pedido) && fs.statSync(pedido).isFile() ? pedido : path.join(dir, "index.html");
    res.writeHead(200, { "Content-Type": tipos[path.extname(archivo)] || "application/octet-stream" });
    fs.createReadStream(archivo).pipe(res);
  });
  return new Promise((resolve) => servidor.listen(puerto, "localhost", () => resolve(servidor)));
}

async function main() {
  const base = Number(values.puerto);
  const apps = values.monolito ? path.resolve(values.monolito) : path.join(__dirname, "..", "apps");
  const url = `http://localhost:${base + 5}`;
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), "labassist-ui-"));
  const e = await levantar({
    dirBackend: path.join(apps, "backend"), dirAuth: values.monolito ? null : path.join(apps, "auth"), base, frontend: url,
  });
  let navegador;
  let servidor;
  let pagina;
  try {
    execFileSync(path.join(apps, "frontend/node_modules/.bin/vite"), ["build", "--outDir", dist, "--emptyOutDir", "--logLevel", "error"], {
      cwd: path.join(apps, "frontend"), stdio: "inherit",
      env: { ...process.env, VITE_API_URL: e.api, VITE_AUTH_URL: e.auth || "" },
    });
    servidor = await servir(dist, base + 5);
    navegador = await chromium.launch({ channel: "chrome", headless: true });
    pagina = await navegador.newPage({ viewport: { width: 1280, height: 900 } });
    pagina.setDefaultTimeout(10000);
    const errores = [];
    pagina.on("pageerror", (error) => errores.push(error.message));
    const foto = async (nombre) => {
      if (!values.capturas) return;
      fs.mkdirSync(values.capturas, { recursive: true });
      await pagina.screenshot({ path: path.join(values.capturas, `${nombre}.png`), fullPage: true });
    };
    const ver = (texto) => pagina.getByText(texto).first().waitFor();
    const boton = (texto) => pagina.getByRole("button", { name: texto, exact: true }).click();
    const llenar = async (campos) => {
      for (const [nombre, valor] of Object.entries(campos)) await pagina.fill(`[name="${nombre}"]`, valor);
    };
    const paso = (texto) => console.log(`✓ ${texto}`);
    const entrar = async (correo, contrasena) => {
      await pagina.goto(`${url}/login`);
      await llenar({ correo, contrasena });
      await pagina.locator("form button[type=submit]").click();
    };
    const salir = async () => { await boton("Cerrar sesión"); await pagina.waitForURL("**/login"); };

    await entrar(e.semilla.correo, "Incorrecta123");
    await ver("Credenciales de acceso inválidas");
    await entrar(e.semilla.correo, e.semilla.clave);
    await pagina.waitForURL("**/usuarios");
    await ver("Docente");
    await foto("01-usuarios");
    paso("login incorrecto y correcto");

    const rosa = { nombre: "Rosa", apellido: "Vega", cedula: "1000000008", correo: "rosa.vega@unl.edu.ec", contrasena: "Segura123", confirmar_contrasena: "Segura123" };
    await pagina.goto(`${url}/usuarios/nuevo`);
    await llenar(rosa);
    const alta = pagina.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith("/usuarios"));
    await pagina.locator("form button[type=submit]").click();
    assert.equal((await alta).status(), 201);
    await pagina.goto(`${url}/usuarios`);
    await ver("rosa.vega@unl.edu.ec");
    paso("crear técnico");

    // Laboratorio, lector y sesión por API; el resto del flujo, por la interfaz.
    const token = await pagina.evaluate(() => localStorage.getItem("token"));
    const api = async (ruta, cuerpo) => {
      const r = await fetch(e.api + ruta, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(cuerpo) });
      assert.ok(r.ok, `${ruta}: ${r.status}`);
      return (await r.json()).data;
    };
    const { laboratorio } = await api("/laboratorios", { codigo: "LAB-1", nombre: "Redes", cantidad_computadoras: 3 });
    await api("/laboratorios/lectores", { id: e.lector.id, capacidad: 10, laboratorio_id: laboratorio.id });
    await api(`/ocupacion/laboratorios/${laboratorio.id}/sesiones`, {});

    await e.lector.presente();
    await pausa(200);
    await pagina.goto(`${url}/registro`);
    await boton("Activar sensor y capturar huella");
    const { orden } = await e.lector.enrolar("huella-ana");
    await ver("Huella capturada correctamente.");
    await llenar({ nombre: "Ana", apellido: "Pérez", cedula: "0100000009", correo: "ana.perez@unl.edu.ec", carrera: "Computación", ciclo: "5" });
    await boton("Registrar estudiante");
    await ver("Contraseña temporal:");
    const temporal = await pagina.locator(".mensaje-exito strong").innerText();
    assert.ok(temporal.length >= 8);
    await foto("02-registro");
    paso("registrar estudiante con huella");

    await e.lector.presente();
    await pausa(200);
    await pagina.goto(`${url}/kiosco`);
    await pagina.locator("#kiosko-laboratorio option", { hasText: "Redes" }).waitFor({ state: "attached" });
    await pagina.selectOption("#kiosko-laboratorio", String(laboratorio.id));
    await boton("Poner sensor en espera");
    const { modo_id } = await e.lector.siguiente("IDENTIFICAR");
    await ver("Esperando la huella del estudiante");
    await pausa(300);
    await e.lector.emitir("IDENTIFICACION", { modo_id, evento_id: "evento-interfaz-0001", slot: orden.slot });
    await ver("Hola, Ana Pérez. Selecciona una PC:");
    await foto("03-kiosco");
    await pagina.locator(".kiosco-pcs button").first().click();
    await ver(/Ingreso registrado en PC-/);
    assert.equal((await e.lector.siguiente("RESULTADO_ASISTENCIA")).resultado, "AUTORIZADA");
    paso("asistencia en el kiosco en tiempo real");

    await pagina.goto(`${url}/reportes`);
    await pagina.getByRole("heading").first().waitFor();
    await salir();
    await entrar("ana.perez@unl.edu.ec", temporal);
    await ver("El acceso estudiantil se realiza mediante huella");
    paso("cerrar sesión; el estudiante no entra con contraseña");

    await entrar(rosa.correo, rosa.contrasena);
    await pagina.waitForURL("**/usuarios");
    await pagina.goto(`${url}/perfil/contrasena`);
    await llenar({ contrasena_actual: "Segura123", contrasena: "Nueva12345", confirmar_contrasena: "Nueva12345" });
    await boton("Cambiar contraseña");
    await ver("Contraseña actualizada.");
    await pagina.waitForURL("**/perfil");
    await ver("Rosa");
    await foto("04-perfil");
    await salir();
    paso("cambiar contraseña y seguir en la sesión");

    await pagina.goto(`${url}/recuperar-contrasena`);
    await pagina.locator("input[type=email]").fill(rosa.correo);
    await pagina.locator("form button[type=submit]").click();
    await ver(/recibirás un enlace/);
    const enlace = JSON.parse(fs.readFileSync(e.correos, "utf8").trim().split("\n").at(-1)).match(/http\S+token=[a-f0-9]{64}/)[0];
    assert.ok(enlace.startsWith(url));
    await pagina.goto(enlace);
    const claves = pagina.locator("input[type=password]");
    await claves.nth(0).fill("Final12345");
    await claves.nth(1).fill("Final12345");
    await pagina.locator("form button[type=submit]").click();
    await ver(/Contraseña actualizada/);
    await entrar(rosa.correo, "Final12345");
    await pagina.waitForURL("**/usuarios");
    paso("recuperar contraseña desde el correo");

    assert.deepEqual(errores, []);
    console.log("Interfaz correcta, sin errores de JavaScript.");
  } catch (error) {
    if (pagina) console.error("En", pagina.url(), "\n", await pagina.locator("body").innerText().catch(() => ""));
    console.error(e.registro());
    throw error;
  } finally {
    await navegador?.close();
    servidor?.close();
    servidor?.closeAllConnections();
    await e.cerrar();
    fs.rmSync(dist, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
