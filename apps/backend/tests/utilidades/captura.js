const crypto = require("node:crypto");

process.env.BIOMETRIA_HMAC_PLANTILLA ||= "ab".repeat(32);
process.env.BIOMETRIA_HMAC_ASOCIACION ||= "cd".repeat(32);

// Deja en la base una captura COMPLETADA, como si el lector hubiera respondido.
async function crearCapturaCompletada(pool, actor) {
  const repo = require("../../src/modules/biometria/biometria.repository");
  const referencia = require("../../src/services/biometria.referencia");
  const lector = { id: "lector-pruebas", capacidad: 100 };
  await pool.query(
    "INSERT INTO biometria_lector (id, capacidad) VALUES ($1, $2) ON CONFLICT DO NOTHING",
    [lector.id, lector.capacidad]
  );
  const id = crypto.randomBytes(32).toString("hex");
  const captura = await repo.crearCaptura(pool, id, lector, actor, [], null);
  await repo.resolverCaptura(pool, {
    ...captura, referencia_hmac: crypto.randomBytes(32).toString("hex"), referencia_version: referencia.VERSION,
  });
  return id;
}

module.exports = { crearCapturaCompletada };
