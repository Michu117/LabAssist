// Copia las cuentas de la base anterior de LabAssist conservando el identificador
// y el hash de la contraseña. Solo lee del origen y se puede repetir.
const config = require("../config");
const { crearPool } = require("./pool");

async function importarCuentas(origen, destino) {
  const { rows } = await origen.query(
    `SELECT c.usuario_id, c.cuenta AS correo, c.clave, c.debe_cambiar_contrasena,
            CASE
              WHEN e.usuario_id IS NOT NULL THEN 'ESTUDIANTE'
              WHEN t.usuario_id IS NOT NULL THEN 'TECNICO_DOCENTE'
            END AS tipo
       FROM cuenta c
       LEFT JOIN estudiante e ON e.usuario_id = c.usuario_id
       LEFT JOIN tecnico_docente t ON t.usuario_id = c.usuario_id
      ORDER BY c.usuario_id`
  );
  const sinTipo = rows.filter((fila) => !fila.tipo).map((fila) => fila.usuario_id);
  const cliente = await destino.connect();
  let importadas = 0;

  try {
    await cliente.query("BEGIN");
    for (const fila of rows) {
      if (!fila.tipo) continue;
      // Una cuenta ya importada no se sobrescribe: su contraseña pudo cambiar.
      const { rowCount } = await cliente.query(
        `INSERT INTO cuenta (usuario_id, correo, clave, tipo, debe_cambiar_contrasena)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (usuario_id) DO NOTHING`,
        [fila.usuario_id, fila.correo, fila.clave, fila.tipo, fila.debe_cambiar_contrasena]
      );
      importadas += rowCount;
    }
    await cliente.query("COMMIT");
  } catch (error) {
    await cliente.query("ROLLBACK");
    throw error;
  } finally {
    cliente.release();
  }
  return { total: rows.length, importadas, sinTipo };
}

async function main() {
  if (!process.env.ORIGEN_DATABASE_URL || !config.databaseUrl) {
    throw new Error("Define ORIGEN_DATABASE_URL (LabAssist) y DATABASE_URL (auth)");
  }
  const origen = crearPool(process.env.ORIGEN_DATABASE_URL);
  const destino = crearPool(config.databaseUrl);
  try {
    const { total, importadas, sinTipo } = await importarCuentas(origen, destino);
    console.log(`Cuentas en el origen: ${total}. Importadas ahora: ${importadas}.`);
    if (sinTipo.length) console.warn(`Omitidas por no ser estudiante ni técnico: ${sinTipo.join(", ")}`);
  } finally {
    await Promise.all([origen.end(), destino.end()]);
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error("Error al importar las cuentas:", error.message);
    process.exit(1);
  });
}

module.exports = { importarCuentas };
