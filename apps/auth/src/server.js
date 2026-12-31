const crypto = require("node:crypto");
const app = require("./app");
const config = require("./config");

// Falla al arrancar, y no en el primer inicio de sesión, si falta configuración.
function comprobarConfiguracion() {
  if (!config.databaseUrl) throw new Error("Falta DATABASE_URL");
  if (config.internalKey.length < 32) throw new Error("AUTH_INTERNAL_KEY debe tener al menos 32 caracteres");
  try {
    crypto.createPrivateKey(config.jwtPrivateKey);
  } catch {
    throw new Error("JWT_PRIVATE_KEY no contiene una clave privada válida (npm run generar:claves)");
  }
}

try {
  comprobarConfiguracion();
} catch (error) {
  console.error("Configuración inválida:", error.message);
  process.exit(1);
}
app.listen(config.port, () => {
  console.log(`Autenticación de LabAssist escuchando en http://localhost:${config.port}`);
});
