const config = require("../config");
const ErrorApi = require("../errores");

// Cliente de la API interna del servicio de autenticación (apps/auth).
async function llamar(metodo, ruta, cuerpo) {
  let respuesta;
  let datos;
  try {
    respuesta = await fetch(`${config.authUrl}/interno/v1/cuentas${ruta}`, {
      method: metodo,
      headers: {
        Authorization: `Bearer ${config.authInternalKey}`,
        ...(cuerpo ? { "Content-Type": "application/json" } : {}),
      },
      body: cuerpo && JSON.stringify(cuerpo),
      signal: AbortSignal.timeout(config.authTimeoutMs),
    });
    datos = await respuesta.json();
  } catch (error) {
    throw noDisponible(metodo, error.cause?.code || error.name);
  }
  if (respuesta.status === 409) {
    throw new ErrorApi(409, "CONFLICTO", "El correo ya está registrado");
  }
  if (!respuesta.ok && respuesta.status !== 404) {
    throw noDisponible(metodo, `HTTP ${respuesta.status} ${datos?.error?.codigo ?? ""}`);
  }
  return { existe: respuesta.ok, ...datos.data };
}

function noDisponible(metodo, motivo) {
  console.error("Servicio de autenticación:", metodo, motivo);
  return new ErrorApi(
    503, "AUTH_NO_DISPONIBLE", "El servicio de autenticación no está disponible. Inténtalo de nuevo."
  );
}

async function deshacerCuenta(usuarioId) {
  try {
    await llamar("DELETE", `/${usuarioId}`);
  } catch {
    console.error("Cuenta por reconciliar (npm run reconciliar:cuentas):", usuarioId);
  }
}

// Sin `contrasena`, el servicio genera una temporal y la devuelve.
async function crearCuenta({ usuario_id, correo, tipo, contrasena }) {
  try {
    return await llamar("POST", "", { usuario_id, correo, tipo, contrasena });
  } catch (error) {
    // Tras un corte no se sabe si la cuenta llegó a crearse.
    if (error.status === 503) await deshacerCuenta(usuario_id);
    throw error;
  }
}

async function cambiarCorreo(usuarioId, correo) {
  const { existe } = await llamar("PATCH", `/${usuarioId}`, { correo });
  if (!existe) console.warn("El usuario no tiene cuenta en el servicio de autenticación:", usuarioId);
}

const eliminarCuenta = (usuarioId) => llamar("DELETE", `/${usuarioId}`);

async function listarCuentas() {
  const cuentas = [];
  const limite = 500;
  for (;;) {
    const desde = cuentas.at(-1)?.usuario_id ?? 0;
    const pagina = (await llamar("GET", `?desde=${desde}&limite=${limite}`)).cuentas;
    cuentas.push(...pagina);
    if (pagina.length < limite) return cuentas;
  }
}

// Confirma la transacción local después del cambio remoto. Si falla al confirmar,
// deshace el cambio remoto para que ambas bases sigan coincidiendo.
async function confirmarCon(cliente, cambioRemoto, deshacer) {
  const resultado = await cambioRemoto();
  try {
    await cliente.query("COMMIT");
  } catch (error) {
    await deshacer?.();
    throw error;
  }
  return resultado;
}

module.exports = {
  crearCuenta, deshacerCuenta, cambiarCorreo, eliminarCuenta, listarCuentas, confirmarCon,
};
