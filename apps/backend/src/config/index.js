// La clave pública se acepta en base64 o como texto PEM.
function leerPem(valor = "") {
  if (!valor) return "";
  return valor.includes("-----BEGIN")
    ? valor.replace(/\\n/g, "\n")
    : Buffer.from(valor, "base64").toString("utf8");
}

const config = {
  port: Number(process.env.PORT) || 3000,
  databaseUrl: process.env.DATABASE_URL || "",
  // Servicio de autenticación: emite los tokens y guarda las credenciales.
  jwtPublicKey: leerPem(process.env.JWT_PUBLIC_KEY),
  jwtIssuer: "labassist-auth",
  jwtAudience: "labassist",
  authUrl: (process.env.AUTH_URL || "http://localhost:3001").replace(/\/+$/, ""),
  authInternalKey: process.env.AUTH_INTERNAL_KEY || "",
  authTimeoutMs: Number(process.env.AUTH_TIMEOUT_MS) || 10000,
  frontendUrl: process.env.FRONTEND_URL || "http://localhost:5173",
  mqttUrl: process.env.MQTT_URL || "mqtt://localhost:1883",
  mqttUsername: process.env.MQTT_USERNAME || "",
  mqttPassword: process.env.MQTT_PASSWORD || "",
  mqttDeviceId: process.env.MQTT_DEVICE_ID || "esp32-as608-01",
};

module.exports = config;
