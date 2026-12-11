const crypto = require("node:crypto");

const CLAVE_PLANTILLA = "11".repeat(32);
const CLAVE_ASOCIACION = "22".repeat(32);

beforeEach(() => {
  process.env.BIOMETRIA_HMAC_PLANTILLA = CLAVE_PLANTILLA;
  process.env.BIOMETRIA_HMAC_ASOCIACION = CLAVE_ASOCIACION;
});

const referencia = require("../src/services/biometria.referencia");

const huella = {
  usuario_id: 7,
  dispositivo_id: "lector-prueba",
  slot: 3,
  enrolamiento_id: "a".repeat(64),
  referencia_hmac: "b".repeat(64),
  referencia_version: 1,
  version: 1,
  estado: "ACTIVA",
};

describe("Referencia biométrica sin plantillas", () => {
  it("limpia el buffer Base64 decodificado en éxito, formato inválido y fallo HMAC", () => {
    for (const [valor, debeFallar, esperado] of [
      ["AQIDBA==", false, /^[a-f0-9]{64}$/],
      ["AQIDB!", false, null],
      ["AQIDBA==", true, null],
    ]) {
      const bytes = Buffer.from(valor, "base64");
      const desde = jest.spyOn(Buffer, "from").mockImplementationOnce(() => bytes);
      try {
        if (debeFallar) {
          delete process.env.BIOMETRIA_HMAC_PLANTILLA;
          expect(() => referencia.referenciaBase64(valor)).toThrow();
        } else {
          const resultado = referencia.referenciaBase64(valor);
          if (esperado) expect(resultado).toMatch(esperado);
          else expect(resultado).toBeNull();
        }
        expect([...bytes]).toEqual(Array(bytes.length).fill(0));
      } finally {
        process.env.BIOMETRIA_HMAC_PLANTILLA = CLAVE_PLANTILLA;
        desde.mockRestore();
      }
    }
  });

  it("calcula un HMAC-SHA-256 de propósito separado sobre los bytes exactos", () => {
    const bytes = Buffer.from([1, 2, 3, 4]);
    const esperado = crypto.createHmac("sha256", Buffer.from(CLAVE_PLANTILLA, "hex"))
      .update("labassist/plantilla/v1\n")
      .update(bytes)
      .digest("hex");
    expect(referencia.referenciaPlantilla(bytes)).toBe(esperado);
    expect(referencia.referenciaPlantilla(bytes)).toMatch(/^[a-f0-9]{64}$/);
  });

  it("no reutiliza la clave de asociación para la referencia de plantilla", () => {
    const bytes = Buffer.from([1, 2, 3, 4]);
    const conOtraClave = crypto.createHmac("sha256", Buffer.from(CLAVE_ASOCIACION, "hex"))
      .update("labassist/plantilla/v1\n")
      .update(bytes)
      .digest("hex");
    expect(referencia.referenciaPlantilla(bytes)).not.toBe(conOtraClave);
    expect(referencia.referenciaPlantilla(Buffer.from([4, 3, 2, 1]))).not.toBe(
      referencia.referenciaPlantilla(bytes)
    );
  });

  it("firma y verifica la asociación canónica", () => {
    const { asociacion_mac, asociacion_version } = referencia.firmarAsociacion(huella);
    expect(asociacion_mac).toMatch(/^[a-f0-9]{64}$/);
    expect(asociacion_version).toBe(1);
    expect(referencia.verificarAsociacion({ ...huella, asociacion_mac, asociacion_version })).toBe(true);
  });

  it("rechaza la MAC si cambia cualquier campo asociado", () => {
    const { asociacion_mac, asociacion_version } = referencia.firmarAsociacion(huella);
    const original = { ...huella, asociacion_mac, asociacion_version };
    const mutaciones = {
      usuario_id: 8,
      dispositivo_id: "otro-lector",
      slot: 4,
      enrolamiento_id: "c".repeat(64),
      referencia_hmac: "d".repeat(64),
      referencia_version: 2,
      version: 2,
      asociacion_version: 2,
      estado: "REVOCADA",
    };
    for (const [campo, valor] of Object.entries(mutaciones)) {
      expect(referencia.verificarAsociacion({ ...original, [campo]: valor })).toBe(false);
    }
    expect(referencia.verificarAsociacion({ ...original, asociacion_mac: "e".repeat(64) })).toBe(false);
    expect(referencia.verificarAsociacion({ ...original, asociacion_mac: null })).toBe(false);
    expect(referencia.verificarAsociacion({ ...original, asociacion_version: 2 })).toBe(false);
    expect(() => referencia.firmarAsociacion(huella, 2)).toThrow("Versión de asociación no admitida");
    expect(() => referencia.referenciaPlantilla(Buffer.from([1]), 2)).toThrow("Versión de referencia no admitida");
  });

  it("falla cerrado si faltan claves o la versión no es válida", () => {
    delete process.env.BIOMETRIA_HMAC_PLANTILLA;
    expect(referencia.disponibles()).toBe(false);
    expect(() => referencia.referenciaPlantilla(Buffer.from([1]))).toThrow(
      expect.objectContaining({ codigo: "BIOMETRIA_NO_CONFIGURADA" })
    );
    process.env.BIOMETRIA_HMAC_PLANTILLA = CLAVE_PLANTILLA;
    delete process.env.BIOMETRIA_HMAC_ASOCIACION;
    expect(referencia.disponibles()).toBe(false);
    expect(() => referencia.firmarAsociacion(huella)).toThrow(
      expect.objectContaining({ codigo: "BIOMETRIA_NO_CONFIGURADA" })
    );
  });
});
