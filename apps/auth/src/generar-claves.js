// Imprime las claves que comparten auth y backend, listas para un archivo .env.
// Solo auth debe recibir JWT_PRIVATE_KEY.
const crypto = require("node:crypto");

const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
});
const base64 = (pem) => Buffer.from(pem).toString("base64");

console.log(`JWT_PRIVATE_KEY=${base64(privateKey)}`);
console.log(`JWT_PUBLIC_KEY=${base64(publicKey)}`);
console.log(`AUTH_INTERNAL_KEY=${crypto.randomBytes(32).toString("hex")}`);
