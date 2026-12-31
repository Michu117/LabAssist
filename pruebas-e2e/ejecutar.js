// Uso:
//   node ejecutar.js                              auth y backend separados
//   node ejecutar.js --monolito RUTA_BACKEND      versión anterior, con login incluido
//   node ejecutar.js --guardar archivo.json       guarda la traza para compararla
const fs = require("node:fs");
const path = require("node:path");
const { parseArgs } = require("node:util");
const { levantar } = require("./entorno");
const { recorrer } = require("./flujo");

const { values } = parseArgs({ options: {
  monolito: { type: "string" }, guardar: { type: "string" }, puerto: { type: "string", default: "53000" },
} });

async function main() {
  const apps = path.join(__dirname, "..", "apps");
  const entorno = await levantar({
    dirBackend: values.monolito ? path.resolve(values.monolito) : path.join(apps, "backend"),
    dirAuth: values.monolito ? null : path.join(apps, "auth"),
    base: Number(values.puerto),
  });
  try {
    const traza = await recorrer(entorno);
    if (values.guardar) fs.writeFileSync(values.guardar, `${JSON.stringify(traza, null, 2)}\n`);
    console.log(`Flujo completo correcto: ${traza.length} comprobaciones.`);
  } catch (error) {
    console.error(entorno.registro());
    throw error;
  } finally {
    await entorno.cerrar();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
