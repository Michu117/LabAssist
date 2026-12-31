const crypto = require("node:crypto");
const { Pool } = require("pg");

const urlPrueba = process.env.TEST_DATABASE_URL;

// Las pruebas de base de datos usan siempre una base separada. Si el nombre
// no contiene "test" se bloquea la ejecución para no tocar otros datos.
function requiereBasePrueba() {
  if (!urlPrueba) {
    console.warn(
      "TEST_DATABASE_URL no está definida; las pruebas de base de datos se omiten."
    );
    return false;
  }
  if (!/test/i.test(urlPrueba)) {
    throw new Error(
      "TEST_DATABASE_URL debe apuntar a una base de datos cuyo nombre contenga 'test'"
    );
  }
  return true;
}

function crearPoolPrueba() {
  return new Pool({ connectionString: urlPrueba, max: 5 });
}

// Prepara el entorno antes de cargar la aplicación. Devuelve false si no hay base.
function prepararEntornoPrueba() {
  process.env.JWT_PRIVATE_KEY = crypto.generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  }).privateKey;
  process.env.AUTH_INTERNAL_KEY = "clave-interna-de-pruebas-de-labassist";
  if (!requiereBasePrueba()) return false;
  process.env.DATABASE_URL = urlPrueba;
  return true;
}

async function reiniciarEsquema(pool) {
  await pool.query("DROP SCHEMA public CASCADE");
  await pool.query("CREATE SCHEMA public");
}

module.exports = {
  requiereBasePrueba,
  crearPoolPrueba,
  reiniciarEsquema,
  prepararEntornoPrueba,
};
