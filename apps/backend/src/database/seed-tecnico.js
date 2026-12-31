const config = require("../config");
const { crearPool } = require("./pool");
const { crearTecnico } = require("../modules/usuarios/usuarios.repository");

// Crea el primer Técnico Docente y su cuenta en el servicio de autenticación, que
// debe estar en marcha. Es idempotente: si ya existe, no vuelve a insertar nada.
async function sembrarTecnico(pool, datos) {
  const { nombre, apellido, cedula, correo, clave } = datos;

  const existente = await pool.query(
    "SELECT id FROM usuario WHERE correo = $1 OR cedula = $2",
    [correo, cedula]
  );
  if (existente.rowCount > 0) {
    return { creado: false, usuarioId: existente.rows[0].id };
  }

  const usuarioId = await crearTecnico(pool, { nombre, apellido, cedula, correo, contrasena: clave });
  return { creado: true, usuarioId };
}

function leerDatosDeEntorno() {
  const datos = {
    nombre: process.env.SEED_TECNICO_NOMBRE,
    apellido: process.env.SEED_TECNICO_APELLIDO,
    cedula: process.env.SEED_TECNICO_CEDULA,
    correo: process.env.SEED_TECNICO_CORREO,
    clave: process.env.SEED_TECNICO_CLAVE,
  };

  const faltantes = Object.entries(datos)
    .filter(([, valor]) => !valor)
    .map(([claveDato]) => `SEED_TECNICO_${claveDato.toUpperCase()}`);

  if (faltantes.length > 0) {
    throw new Error(`Faltan variables de entorno: ${faltantes.join(", ")}`);
  }

  return datos;
}

async function main() {
  if (!config.databaseUrl) {
    console.error("Falta la variable de entorno DATABASE_URL");
    process.exit(1);
  }

  const datos = leerDatosDeEntorno();
  const pool = crearPool(config.databaseUrl);

  try {
    const resultado = await sembrarTecnico(pool, datos);
    if (resultado.creado) {
      console.log(`Técnico Docente creado con id ${resultado.usuarioId}.`);
    } else {
      console.log("El Técnico Docente ya existía, no se creó de nuevo.");
    }
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error("Error al sembrar el Técnico Docente:", error.message);
    process.exit(1);
  });
}

module.exports = { sembrarTecnico };
