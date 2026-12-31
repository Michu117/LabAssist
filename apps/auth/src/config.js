// Las claves PEM se aceptan en base64 (cómodo para variables de entorno) o como
// texto PEM con saltos de línea reales o escapados.
function leerPem(valor = "") {
  if (!valor) return "";
  return valor.includes("-----BEGIN")
    ? valor.replace(/\\n/g, "\n")
    : Buffer.from(valor, "base64").toString("utf8");
}

const config = {
  port: Number(process.env.PORT) || 3001,
  databaseUrl: process.env.DATABASE_URL || "",
  jwtPrivateKey: leerPem(process.env.JWT_PRIVATE_KEY),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || "1h",
  jwtIssuer: "labassist-auth",
  jwtAudience: "labassist",
  internalKey: process.env.AUTH_INTERNAL_KEY || "",
  frontendUrl: process.env.FRONTEND_URL || "http://localhost:5173",
  // Número de proxies delante del servicio; permite limitar por la IP real.
  trustProxy: Number(process.env.TRUST_PROXY) || 0,
};

module.exports = config;
