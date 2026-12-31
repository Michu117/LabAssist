// Compara los usuarios con las cuentas del servicio de autenticación. Sin
// argumentos solo informa; con --aplicar corrige lo que tiene arreglo seguro.
const config = require("../config");
const { crearPool } = require("./pool");
const auth = require("../services/auth.cliente");

// Una cuenta recién creada puede pertenecer a un registro que aún no se confirma.
const ANTIGUEDAD_MINIMA_MS = 10 * 60 * 1000;

async function compararCuentas(pool) {
  const cuentas = await auth.listarCuentas();
  const { rows } = await pool.query("SELECT id, correo FROM usuario");
  const usuarios = new Map(rows.map((fila) => [fila.id, fila.correo]));
  const conCuenta = new Set(cuentas.map((cuenta) => cuenta.usuario_id));
  return {
    huerfanas: cuentas.filter((cuenta) => !usuarios.has(cuenta.usuario_id)
      && Date.now() - new Date(cuenta.creada_en).getTime() > ANTIGUEDAD_MINIMA_MS),
    correoDistinto: cuentas
      .filter((cuenta) => usuarios.has(cuenta.usuario_id) && usuarios.get(cuenta.usuario_id) !== cuenta.correo)
      .map((cuenta) => ({ usuario_id: cuenta.usuario_id, correo: usuarios.get(cuenta.usuario_id) })),
    sinCuenta: rows.filter((fila) => !conCuenta.has(fila.id)).map((fila) => fila.id),
  };
}

async function reconciliar(pool, { aplicar = false } = {}) {
  const diferencias = await compararCuentas(pool);
  if (aplicar) {
    for (const { usuario_id } of diferencias.huerfanas) await auth.eliminarCuenta(usuario_id);
    for (const { usuario_id, correo } of diferencias.correoDistinto) await auth.cambiarCorreo(usuario_id, correo);
  }
  return diferencias;
}

async function main() {
  if (!config.databaseUrl) throw new Error("Falta la variable de entorno DATABASE_URL");
  const aplicar = process.argv.includes("--aplicar");
  const pool = crearPool(config.databaseUrl);
  try {
    const { huerfanas, correoDistinto, sinCuenta } = await reconciliar(pool, { aplicar });
    const ids = (lista) => lista.map((x) => x.usuario_id ?? x).join(", ") || "ninguna";
    console.log(`Cuentas sin usuario${aplicar ? " (eliminadas)" : ""}: ${ids(huerfanas)}`);
    console.log(`Cuentas con otro correo${aplicar ? " (corregidas)" : ""}: ${ids(correoDistinto)}`);
    console.log(`Usuarios sin cuenta (requieren revisión manual): ${ids(sinCuenta)}`);
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error("Error al reconciliar las cuentas:", error.message);
    process.exit(1);
  });
}

module.exports = { reconciliar };
