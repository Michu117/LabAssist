const express = require("express");
const cors = require("cors");

const config = require("./config");
const saludRoutes = require("./modules/salud/salud.routes");
const authRoutes = require("./modules/auth/auth.routes");
const cuentasRoutes = require("./modules/cuentas/cuentas.routes");
const { manejarNoEncontrado, manejarError } = require("./middlewares/error");

const app = express();
app.set("trust proxy", config.trustProxy);
app.disable("x-powered-by");
app.use(express.json());

app.use("/interno/v1/cuentas", cuentasRoutes);
app.use("/api/v1", cors({ origin: config.frontendUrl }));
app.use("/api/v1/salud", saludRoutes);
app.use("/api/v1/auth", authRoutes);

app.use(manejarNoEncontrado);
app.use(manejarError);

module.exports = app;
