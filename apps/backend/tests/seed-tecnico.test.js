const {
  requiereBasePrueba,
  crearPoolPrueba,
  reiniciarEsquema,
} = require("./utilidades/db");
const { iniciarAuthDoble } = require("./utilidades/auth");
const { ejecutarMigraciones } = require("../src/database/migrate");
const { sembrarTecnico } = require("../src/database/seed-tecnico");

const datosSemilla = {
  nombre: "Tecnico",
  apellido: "Docente",
  cedula: "1100000007",
  correo: "tecnico@unl.edu.ec",
  clave: "Tecnico123",
};

const hayBaseDePruebas = requiereBasePrueba();

(hayBaseDePruebas ? describe : describe.skip)("Semilla del Técnico Docente", () => {
  let pool;
  let auth;

  beforeAll(async () => {
    auth = await iniciarAuthDoble();
    pool = crearPoolPrueba();
    await reiniciarEsquema(pool);
    await ejecutarMigraciones(pool);
  });

  afterAll(async () => {
    await pool.end();
    await auth.cerrar();
  });

  it("crea el usuario, su cuenta y su fila en tecnico_docente", async () => {
    const resultado = await sembrarTecnico(pool, datosSemilla);

    expect(resultado.creado).toBe(true);

    const usuario = await pool.query("SELECT * FROM usuario WHERE cedula = $1", [
      datosSemilla.cedula,
    ]);
    expect(usuario.rowCount).toBe(1);
    expect(usuario.rows[0].correo).toBe(datosSemilla.correo);

    const tecnico = await pool.query(
      "SELECT * FROM tecnico_docente WHERE usuario_id = $1",
      [usuario.rows[0].id]
    );
    expect(tecnico.rowCount).toBe(1);

    expect(auth.cuentas.get(usuario.rows[0].id)).toMatchObject({
      correo: datosSemilla.correo,
      tipo: "TECNICO_DOCENTE",
      contrasena: datosSemilla.clave,
    });
  });

  it("no duplica el Técnico Docente si ya existe", async () => {
    await sembrarTecnico(pool, datosSemilla);
    const resultado = await sembrarTecnico(pool, datosSemilla);

    expect(resultado.creado).toBe(false);

    const usuarios = await pool.query("SELECT COUNT(*)::int AS total FROM usuario");
    expect(usuarios.rows[0].total).toBe(1);
    expect(auth.cuentas.size).toBe(1);
  });

  it("la huella queda en NULL porque está fuera de este avance", async () => {
    await sembrarTecnico(pool, datosSemilla);

    const { rows } = await pool.query("SELECT huella FROM estudiante");
    expect(rows).toEqual([]);
  });
});
