const fs = require("node:fs");
const path = require("node:path");
const {
  requiereBasePrueba,
  crearPoolPrueba,
  reiniciarEsquema,
} = require("./utilidades/db");
const { ejecutarMigraciones } = require("../src/database/migrate");

const hayBaseDePruebas = requiereBasePrueba();

(hayBaseDePruebas ? describe : describe.skip)("Migraciones", () => {
  let pool;

  beforeAll(async () => {
    pool = crearPoolPrueba();
    await reiniciarEsquema(pool);
  });

  afterAll(async () => {
    await pool.end();
  });

  it("crea las cuatro tablas del dominio", async () => {
    await reiniciarEsquema(pool);
    await ejecutarMigraciones(pool);

    const { rows } = await pool.query(
      `SELECT table_name
         FROM information_schema.tables
        WHERE table_schema = 'public'
          AND table_name IN ('usuario', 'cuenta', 'estudiante', 'tecnico_docente')`
    );

    expect(rows.map((fila) => fila.table_name).sort()).toEqual([
      "cuenta",
      "estudiante",
      "tecnico_docente",
      "usuario",
    ]);
  });

  it("registra las migraciones aplicadas y no las repite", async () => {
    await reiniciarEsquema(pool);
    const primeraVez = await ejecutarMigraciones(pool);
    const segundaVez = await ejecutarMigraciones(pool);

    expect(primeraVez).toContain("001_esquema_inicial.sql");
    expect(segundaVez).toEqual([]);

    const { rows } = await pool.query(
      "SELECT COUNT(*)::int AS total FROM migracion"
    );
    expect(rows[0].total).toBe(15);
    expect((await pool.query("SELECT 1 FROM migracion WHERE nombre LIKE '014_%'")).rowCount).toBe(0);
    expect((await pool.query("SELECT 1 FROM migracion WHERE nombre = '015_hu07_esquema_aditivo.sql'")).rowCount).toBe(1);
  });

  it("aplica el esquema biométrico aditivo sin ejecutar 014 ni alterar datos legados sintéticos", async () => {
    await reiniciarEsquema(pool);
    const dir = path.join(__dirname, "../src/database/migrations");
    const base = fs.readdirSync(dir).filter((nombre) => /^(00[1-9]|01[0-3])_.+\.sql$/.test(nombre)).sort();
    expect(base).toHaveLength(13);
    await pool.query("CREATE TABLE migracion (nombre VARCHAR(255) PRIMARY KEY, aplicada_en TIMESTAMPTZ NOT NULL DEFAULT now())");
    for (const nombre of base) {
      await pool.query(fs.readFileSync(path.join(dir, nombre), "utf8"));
      await pool.query("INSERT INTO migracion(nombre) VALUES ($1)", [nombre]);
    }
    const { rows: [{ id }] } = await pool.query(
      "INSERT INTO usuario(nombre,apellido,cedula,correo) VALUES('Histórico','Sintético','0100000019','historico@example.test') RETURNING id"
    );
    await pool.query(
      `INSERT INTO biometria_captura(id,token_hash,estado,plantilla,dispositivo_id,creada_por,slot)
       VALUES ($1,$2,'COMPLETADA','plantilla-fixture','lector-historico',$3,17)`,
      ["a".repeat(64), "b".repeat(64), id]
    );
    await pool.query(
      "INSERT INTO huella_estudiante(usuario_id,plantilla,dispositivo_id,slot) VALUES($1,'huella-fixture','lector-historico',17)", [id]
    );

    expect(await ejecutarMigraciones(pool)).toEqual(["015_hu07_esquema_aditivo.sql", "016_reserva_sin_cuenta.sql"]);
    expect(await ejecutarMigraciones(pool)).toEqual([]);
    expect((await pool.query("SELECT estado,plantilla,slot FROM biometria_captura WHERE id=$1", ["a".repeat(64)])).rows)
      .toEqual([{ estado: "COMPLETADA", plantilla: "plantilla-fixture", slot: 17 }]);
    expect((await pool.query("SELECT plantilla,slot FROM huella_estudiante WHERE usuario_id=$1", [id])).rows)
      .toEqual([{ plantilla: "huella-fixture", slot: 17 }]);
    expect((await pool.query("SELECT 1 FROM migracion WHERE nombre LIKE '014_%'")).rowCount).toBe(0);
    expect((await pool.query("SELECT 1 FROM huella_estudiante_protegida")).rowCount).toBe(0);
  });

  it("las tablas no tienen columnas fuera del UML", async () => {
    await reiniciarEsquema(pool);
    await ejecutarMigraciones(pool);

    const esperado = {
      usuario: ["id", "nombre", "apellido", "cedula", "correo"],
      cuenta: ["usuario_id", "cuenta", "clave", "debe_cambiar_contrasena"],
      estudiante: ["usuario_id", "carrera", "ciclo", "ciclo_id", "huella"],
      tecnico_docente: ["usuario_id"],
    };

    for (const [tabla, columnasEsperadas] of Object.entries(esperado)) {
      const { rows } = await pool.query(
        `SELECT column_name
           FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = $1`,
        [tabla]
      );
      const columnas = rows.map((fila) => fila.column_name).sort();
      expect(columnas).toEqual([...columnasEsperadas].sort());
    }
  });
});
