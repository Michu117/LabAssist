// Se precarga con `node -r` en el proceso que envía correos: reemplaza la API de
// Gmail y guarda los mensajes en CORREOS_SIMULADOS en lugar de enviarlos.
const fs = require("node:fs");
const { createRequire } = require("node:module");
const path = require("node:path");

const { google } = createRequire(path.join(process.cwd(), "package.json"))("googleapis");
google.gmail = () => ({
  users: {
    messages: {
      async send({ requestBody }) {
        const texto = Buffer.from(requestBody.raw, "base64url").toString("utf8");
        fs.appendFileSync(process.env.CORREOS_SIMULADOS, `${JSON.stringify(texto)}\n`);
      },
    },
  },
});
