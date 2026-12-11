/*
 * LabAssist: ESP32 + AS608 + MQTT.
 *
 * Librerias Arduino:
 * - Adafruit Fingerprint Sensor Library
 * - PubSubClient
 *
 * El backend publica una orden ENROLAR. La ESP32 captura dos imagenes,
 * crea el modelo, lo carga desde el slot y ejecuta UPLOAD para leer los
 * bytes reales de la plantilla. La plantilla se envia en Base64 por MQTT
 * como dato transitorio: el backend calcula su HMAC y la descarta. El sketch
 * no persiste la plantilla ni la imprime en el puerto serie; solo informa el
 * tamano. La memoria RAM del microcontrolador no puede borrarse de forma
 * garantizada.
 */

#include <Adafruit_Fingerprint.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>
#include <time.h>
#include <WiFi.h>

const char *WIFI_SSID = "WIFI";
const char *WIFI_PASSWORD = "CLAVE";
const char *MQTT_HOST = "10.20.136.240"; // IP del computador con Docker
const uint16_t MQTT_PORT = 1883;

const char* MQTT_USER = "";
const char* MQTT_PASSWORD = "";

const char* DISPOSITIVO_ID = "esp32-as608-01";

const char* TOPIC_COMANDOS =
    "labassist/biometria/esp32-as608-01/comandos";

const char* TOPIC_EVENTOS =
    "labassist/biometria/esp32-as608-01/eventos";

const char* TOPIC_RESPUESTAS =
    "labassist/biometria/esp32-as608-01/respuestas";

// =====================================================
// CONFIGURACION AS608
// =====================================================

const int PIN_RX = 27;
const int PIN_TX = 26;

const uint32_t BAUD_SENSOR = 57600;
const uint16_t CAPACIDAD_MAXIMA = 300;

HardwareSerial sensorSerial(2);
Adafruit_Fingerprint sensor(&sensorSerial);

WiFiClient red;
PubSubClient mqtt(red);

// =====================================================
// VARIABLES DE CONTROL
// =====================================================

bool sensorDisponible = false;
bool inventarioValido = false;

bool slotsOcupados[CAPACIDAD_MAXIMA + 1] = {};

uint16_t capacidad = CAPACIDAD_MAXIMA;

uint32_t ultimoEstado = 0;
uint32_t ultimoIntentoMQTT = 0;
uint32_t ultimoIntentoWiFi = 0;
uint32_t ultimaLectura = 0;
uint32_t ultimoReenvio = 0;

const uint32_t INTERVALO_ESTADO = 5000;
const uint32_t INTERVALO_RECONEXION = 3000;

bool estadoPendiente = true;
bool esperarRetiro = false;

// Enrolamiento

String capturaId = "";
uint16_t slotCaptura = 0;
uint64_t venceCaptura = 0;

String resultadoPendiente = "";
String capturaResultado = "";
uint16_t slotResultado = 0;

// Identificacion y asistencia

String modoId = "";
String modoDetenido = "";

String eventoAsistencia = "";
String asistenciaPendiente = "";

uint64_t venceModo = 0;
uint64_t venceAsistencia = 0;

uint32_t ultimoEnvioAsistencia = 0;

enum FaseCaptura {
  SIN_CAPTURA,
  PRIMERA_HUELLA,
  RETIRAR_DEDO,
  SEGUNDA_HUELLA
};

FaseCaptura fase = SIN_CAPTURA;

const char BASE64[] =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
    "abcdefghijklmnopqrstuvwxyz"
    "0123456789+/";

// =====================================================
// RELOJ NTP
// =====================================================

uint64_t ahoraMs() {
  struct timeval tv;
  gettimeofday(&tv, nullptr);

  return ((uint64_t)tv.tv_sec * 1000ULL)
       + ((uint64_t)tv.tv_usec / 1000ULL);
}

bool relojValido() {
  return time(nullptr) > 1700000000;
}

uint64_t convertirFecha(const char* valor) {

  if (!valor) return 0;

  size_t longitud = strlen(valor);

  if (longitud != 20 && longitud != 24) {
    return 0;
  }

  if (valor[4] != '-' ||
      valor[7] != '-' ||
      valor[10] != 'T' ||
      valor[13] != ':' ||
      valor[16] != ':' ||
      valor[longitud - 1] != 'Z' ||
      (longitud == 24 && valor[19] != '.')) {
    return 0;
  }

  for (size_t i = 0; i < longitud - 1; i++) {

    if (i == 4 || i == 7 || i == 10 ||
        i == 13 || i == 16 || i == 19) {
      continue;
    }

    if (valor[i] < '0' || valor[i] > '9') {
      return 0;
    }
  }

  auto dos = [valor](size_t i) {
    return (valor[i] - '0') * 10
         + valor[i + 1] - '0';
  };

  int anio = 100 * dos(0) + dos(2);
  int mes = dos(5);
  int dia = dos(8);

  int hora = dos(11);
  int minuto = dos(14);
  int segundo = dos(17);

  if (anio < 2024 || anio > 2099 ||
      mes < 1 || mes > 12 ||
      hora > 23 || minuto > 59 ||
      segundo > 59) {
    return 0;
  }

  int diasMes[] = {
    31, 28 + (anio % 4 == 0),
    31, 30, 31, 30,
    31, 31, 30, 31, 30, 31
  };

  if (dia < 1 || dia > diasMes[mes - 1]) {
    return 0;
  }

  int dias = dia - 1;

  for (int y = 1970; y < anio; y++) {
    dias += 365 + (y % 4 == 0);
  }

  for (int m = 1; m < mes; m++) {
    dias += diasMes[m - 1];
  }

  int ms = longitud == 24
      ? dos(20) * 10 + valor[22] - '0'
      : 0;

  return (((uint64_t(dias) * 24 + hora)
          * 60 + minuto)
          * 60 + segundo) * 1000ULL + ms;
}

// =====================================================
// COMUNICACION CON EL SENSOR
// =====================================================

bool leerExacto(
    uint8_t* destino,
    size_t cantidad,
    uint32_t limite
) {

  size_t leidos = 0;
  uint32_t inicio = millis();

  while (leidos < cantidad &&
         millis() - inicio < limite) {

    if (sensorSerial.available()) {
      destino[leidos++] = sensorSerial.read();
    } else {
      delay(1);
    }
  }

  return leidos == cantidad;
}

bool leerPaquete(
    uint8_t& tipo,
    uint8_t* datos,
    uint16_t& longitud
) {

  uint8_t byte;
  uint32_t inicio = millis();

  do {

    if (!leerExacto(&byte, 1, 500)) {
      return false;
    }

    if (millis() - inicio > 1000) {
      return false;
    }

  } while (byte != 0xEF);

  uint8_t siguiente;

  if (!leerExacto(&siguiente, 1, 500) ||
      siguiente != 0x01) {
    return false;
  }

  uint8_t direccion[4];
  uint8_t longitudBytes[2];

  if (!leerExacto(direccion, 4, 500)) return false;
  if (!leerExacto(&tipo, 1, 500)) return false;
  if (!leerExacto(longitudBytes, 2, 500)) return false;

  uint16_t longitudPaquete =
      ((uint16_t)longitudBytes[0] << 8)
      | longitudBytes[1];

  if (longitudPaquete < 2 ||
      longitudPaquete - 2 > 256) {
    return false;
  }

  longitud = longitudPaquete - 2;

  if (!leerExacto(datos, longitud, 1500)) {
    return false;
  }

  uint8_t checksum[2];

  if (!leerExacto(checksum, 2, 500)) {
    return false;
  }

  uint16_t esperado =
      tipo + longitudBytes[0] + longitudBytes[1];

  for (uint16_t i = 0; i < longitud; i++) {
    esperado += datos[i];
  }

  uint16_t recibido =
      ((uint16_t)checksum[0] << 8) | checksum[1];

  return esperado == recibido;
}

// =====================================================
// INVENTARIO REAL DE SLOTS
// =====================================================

bool actualizarInventario() {

  bool nuevoInventario[CAPACIDAD_MAXIMA + 1] = {};

  uint8_t paginas = capacidad / 256 + 1;

  for (uint8_t pagina = 0; pagina < paginas; pagina++) {

    uint8_t comando[] = {
      0xEF, 0x01,
      0xFF, 0xFF, 0xFF, 0xFF,
      0x01,
      0x00, 0x04,
      0x1F,
      pagina,
      0x00,
      (uint8_t)(0x24 + pagina)
    };

    while (sensorSerial.available()) {
      sensorSerial.read();
    }

    sensorSerial.write(comando, sizeof(comando));
    sensorSerial.flush();

    uint8_t tipo;
    uint8_t datos[256];
    uint16_t longitud;

    if (!leerPaquete(tipo, datos, longitud) ||
        tipo != 0x07 ||
        longitud != 33 ||
        datos[0] != 0x00) {

      inventarioValido = false;

      Serial.println(
          "ERROR: No se pudo consultar inventario AS608"
      );

      return false;
    }

    for (uint16_t i = 0; i < 256; i++) {

      uint16_t slot = pagina * 256 + i;

      if (slot >= 1 && slot <= capacidad) {

        nuevoInventario[slot] =
            (datos[1 + i / 8] & (1 << (i % 8))) != 0;
      }
    }
  }

  memcpy(
      slotsOcupados,
      nuevoInventario,
      sizeof(slotsOcupados)
  );

  inventarioValido = true;
  estadoPendiente = true;

  Serial.println("Inventario AS608 actualizado");

  return true;
}

// =====================================================
// CODIFICACION BASE64
// =====================================================

String codificarBase64(
    const uint8_t* datos,
    size_t cantidad
) {

  String salida;

  salida.reserve(((cantidad + 2) / 3) * 4);

  for (size_t i = 0; i < cantidad; i += 3) {

    uint32_t valor = (uint32_t)datos[i] << 16;

    if (i + 1 < cantidad) {
      valor |= (uint32_t)datos[i + 1] << 8;
    }

    if (i + 2 < cantidad) {
      valor |= datos[i + 2];
    }

    salida += BASE64[(valor >> 18) & 0x3F];
    salida += BASE64[(valor >> 12) & 0x3F];

    salida += i + 1 < cantidad
        ? BASE64[(valor >> 6) & 0x3F]
        : '=';

    salida += i + 2 < cantidad
        ? BASE64[valor & 0x3F]
        : '=';
  }

  return salida;
}

// =====================================================
// DESCARGAR PLANTILLA COMPLETA
// =====================================================

bool descargarPlantilla(
    uint16_t slot,
    String& plantilla
) {

  if (sensor.loadModel(slot) != FINGERPRINT_OK) {
    return false;
  }

  if (sensor.getModel() != FINGERPRINT_OK) {
    return false;
  }

  uint8_t paquete[256];
  uint8_t plantillaBytes[2048];

  size_t total = 0;
  bool paqueteFinal = false;

  uint32_t inicio = millis();

  while (millis() - inicio < 10000) {

    uint16_t longitud;
    uint8_t tipo;

    if (!leerPaquete(tipo, paquete, longitud)) {
      return false;
    }

    if (tipo != 0x02 && tipo != 0x08) {
      return false;
    }

    if (total + longitud > sizeof(plantillaBytes)) {
      return false;
    }

    memcpy(
        plantillaBytes + total,
        paquete,
        longitud
    );

    total += longitud;

    if (tipo == 0x08) {
      paqueteFinal = true;
      break;
    }
  }

  if (!paqueteFinal || total == 0) {
    return false;
  }

  plantilla = codificarBase64(plantillaBytes, total);

  Serial.printf(
      "Plantilla obtenida: %u bytes\n",
      (unsigned int)total
  );

  return true;
}

// =====================================================
// PUBLICAR MENSAJES MQTT
// =====================================================

bool publicarJson(JsonDocument& documento) {

  if (!mqtt.connected()) return false;

  String mensaje;
  serializeJson(documento, mensaje);

  return mqtt.publish(
      TOPIC_EVENTOS,
      mensaje.c_str(),
      false
  );
}

// =====================================================
// PUBLICAR ESTADO DEL LECTOR
// =====================================================

void publicarEstado() {

  if (!mqtt.connected()) return;

  if (!relojValido()) {
    Serial.println("Esperando sincronizacion NTP...");
    return;
  }

  JsonDocument documento;

  documento["operacion"] = "ESTADO";
  documento["dispositivo_id"] = DISPOSITIVO_ID;
  documento["emitido_en"] = ahoraMs();

  bool listo = sensorDisponible
            && inventarioValido
            && fase == SIN_CAPTURA
            && !asistenciaPendiente.length();

  documento["listo"] = listo;

  JsonArray slots =
      documento["slots_ocupados"].to<JsonArray>();

  uint16_t cantidad = 0;

  for (uint16_t i = 1; i <= capacidad; i++) {

    if (slotsOcupados[i]) {
      slots.add(i);
      cantidad++;
    }
  }

  bool publicado = publicarJson(documento);

  estadoPendiente = !publicado;

  Serial.printf(
      "ESTADO %s | listo=%s | slots=%u\n",
      publicado ? "publicado" : "ERROR",
      listo ? "true" : "false",
      cantidad
  );
}

// =====================================================
// RESULTADO DEL ENROLAMIENTO
// =====================================================

void publicarResultado(
    const String& id,
    uint16_t slot,
    bool correcto,
    const String& plantilla,
    const char* codigo
) {

  JsonDocument documento;

  documento["operacion"] = "RESULTADO_ENROLAR";
  documento["dispositivo_id"] = DISPOSITIVO_ID;
  documento["captura_id"] = id;
  documento["slot"] = slot;

  if (correcto) {

    documento["resultado"] = "OK";
    documento["plantilla"] = plantilla;

  } else {

    documento["resultado"] = "ERROR";
    documento["codigo"] = codigo;
  }

  resultadoPendiente = "";

  serializeJson(documento, resultadoPendiente);

  capturaResultado = id;
  slotResultado = slot;

  ultimoReenvio = millis();

  bool publicado = mqtt.connected() &&
      mqtt.publish(
          TOPIC_EVENTOS,
          resultadoPendiente.c_str(),
          false
      );

  Serial.printf(
      "RESULTADO_ENROLAR: %s | MQTT: %s\n",
      correcto ? "OK" : codigo,
      publicado ? "publicado" : "pendiente"
  );
}

void finalizarCaptura(
    bool correcto,
    const String& plantilla,
    const char* codigo
) {

  publicarResultado(
      capturaId,
      slotCaptura,
      correcto,
      plantilla,
      codigo
  );

  fase = SIN_CAPTURA;

  capturaId = "";
  slotCaptura = 0;
  venceCaptura = 0;

  esperarRetiro = true;
  estadoPendiente = true;

  actualizarInventario();
}

// =====================================================
// INICIAR ENROLAMIENTO
// =====================================================

void iniciarEnrolamiento(JsonDocument& documento) {

  String id = documento["captura_id"] | "";
  uint16_t slot = documento["slot"] | 0;

  uint64_t vencimiento = convertirFecha(
      documento["vence_en"] | ""
  );

  if (id.length() != 64 ||
      slot == 0 ||
      slot > capacidad ||
      !relojValido() ||
      vencimiento <= ahoraMs()) {

    Serial.println("Orden ENROLAR invalida o vencida");

    return;
  }

  if (id == capturaId && fase != SIN_CAPTURA) {
    return;
  }

  if (id == capturaResultado &&
      resultadoPendiente.length()) {

    mqtt.publish(
        TOPIC_EVENTOS,
        resultadoPendiente.c_str(),
        false
    );

    return;
  }

  if (fase != SIN_CAPTURA ||
      asistenciaPendiente.length() ||
      resultadoPendiente.length()) {

    Serial.println("Sensor ocupado o resultado sin acuse");

    return;
  }

  if (!sensorDisponible ||
      !actualizarInventario()) {

    publicarResultado(
        id, slot, false, "", "CAPTURA_FALLIDA"
    );

    return;
  }

  if (slotsOcupados[slot]) {

    publicarResultado(
        id, slot, false, "", "SLOT_OCUPADO"
    );

    return;
  }

  capturaId = id;
  slotCaptura = slot;
  venceCaptura = vencimiento;

  fase = PRIMERA_HUELLA;
  estadoPendiente = true;

  Serial.println();
  Serial.println("===== ENROLAMIENTO INICIADO =====");

  Serial.printf(
      "Slot asignado por backend: %u\n",
      slotCaptura
  );

  Serial.println("Coloca el dedo en el sensor...");
}

// =====================================================
// PROCESAR ENROLAMIENTO
// =====================================================

void procesarEnrolamiento() {

  if (fase == SIN_CAPTURA) return;

  if (!relojValido() ||
      ahoraMs() >= venceCaptura) {

    Serial.println("Captura vencida");

    finalizarCaptura(
        false, "", "CAPTURA_FALLIDA"
    );

    return;
  }

  if (millis() - ultimaLectura < 150) return;

  ultimaLectura = millis();

  uint8_t resultado = sensor.getImage();

  if (fase == RETIRAR_DEDO) {

    if (resultado == FINGERPRINT_NOFINGER) {

      fase = SEGUNDA_HUELLA;

      Serial.println(
          "Coloca el mismo dedo nuevamente..."
      );

    } else if (resultado != FINGERPRINT_OK) {

      finalizarCaptura(
          false, "", "CAPTURA_FALLIDA"
      );
    }

    return;
  }

  if (resultado == FINGERPRINT_NOFINGER) {
    return;
  }

  if (resultado != FINGERPRINT_OK) {

    finalizarCaptura(
        false, "", "CAPTURA_FALLIDA"
    );

    return;
  }

  if (fase == PRIMERA_HUELLA) {

    if (sensor.image2Tz(1) != FINGERPRINT_OK) {

      finalizarCaptura(
          false, "", "CAPTURA_FALLIDA"
      );

      return;
    }

    // Verificar si la huella ya existe.

    uint8_t busqueda = sensor.fingerFastSearch();

    if (busqueda == FINGERPRINT_OK) {

      finalizarCaptura(
          false, "", "HUELLA_DUPLICADA"
      );

      return;
    }

    if (busqueda != FINGERPRINT_NOTFOUND) {

      finalizarCaptura(
          false, "", "CAPTURA_FALLIDA"
      );

      return;
    }

    fase = RETIRAR_DEDO;

    Serial.println("Primera huella capturada");
    Serial.println("Retira el dedo...");

    return;
  }

  if (fase == SEGUNDA_HUELLA) {

    if (sensor.image2Tz(2) != FINGERPRINT_OK ||
        sensor.createModel() != FINGERPRINT_OK) {

      finalizarCaptura(
          false, "", "CAPTURA_FALLIDA"
      );

      return;
    }

    // Verificar nuevamente el slot.

    if (!actualizarInventario()) {

      finalizarCaptura(
          false, "", "CAPTURA_FALLIDA"
      );

      return;
    }

    if (slotsOcupados[slotCaptura]) {

      finalizarCaptura(
          false, "", "SLOT_OCUPADO"
      );

      return;
    }

    if (sensor.storeModel(slotCaptura)
        != FINGERPRINT_OK) {

      finalizarCaptura(
          false, "", "CAPTURA_FALLIDA"
      );

      return;
    }

    slotsOcupados[slotCaptura] = true;

    Serial.println("Huella almacenada en AS608");

    String plantilla;

    if (!descargarPlantilla(slotCaptura, plantilla)) {

      Serial.println("ERROR: descarga de plantilla");

      finalizarCaptura(
          false, "", "CAPTURA_FALLIDA"
      );

      return;
    }

    Serial.println("Enrolamiento completado en sensor");

    finalizarCaptura(true, plantilla, "");
  }
}

// =====================================================
// VALIDAR IDENTIFICADOR DEL MODO
// =====================================================

bool idHex(const String& id) {

  if (id.length() != 64) return false;

  for (size_t i = 0; i < id.length(); i++) {

    char c = id[i];

    if (!((c >= '0' && c <= '9') ||
          (c >= 'a' && c <= 'f'))) {

      return false;
    }
  }

  return true;
}

// =====================================================
// LIMPIAR EVENTO DE ASISTENCIA
// =====================================================

void limpiarAsistencia() {

  asistenciaPendiente = "";
  eventoAsistencia = "";

  venceAsistencia = 0;

  esperarRetiro = true;
  estadoPendiente = true;
}

// =====================================================
// DETENER IDENTIFICACION
// =====================================================

void detenerIdentificacion() {

  modoDetenido = modoId;

  modoId = "";
  venceModo = 0;

  limpiarAsistencia();

  Serial.println();
  Serial.println("================================");
  Serial.println("MODO DE IDENTIFICACION FINALIZADO");
  Serial.println("================================");
}

// =====================================================
// ACTIVAR IDENTIFICACION BIOMETRICA
// =====================================================

void iniciarIdentificacion(JsonDocument& documento) {

  String id = documento["modo_id"] | "";

  uint64_t vencimiento = convertirFecha(
      documento["vence_en"] | ""
  );

  uint64_t ahora = ahoraMs();

  if (!idHex(id) ||
      !relojValido() ||
      vencimiento <= ahora ||
      vencimiento - ahora > 915000ULL) {

    Serial.println("IDENTIFICAR invalido o vencido");

    return;
  }

  // No reiniciar el plazo cuando el backend
  // reenvia el mismo modo.

  if (id == modoId || id == modoDetenido) {
    return;
  }

  limpiarAsistencia();

  modoId = id;
  venceModo = vencimiento;

  Serial.println();
  Serial.println("================================");
  Serial.println("IDENTIFICACION ACTIVADA");
  Serial.println("================================");

  Serial.println("Retira el dedo del sensor");
  Serial.println("Esperando huellas de estudiantes...");

  Serial.printf(
      "Tiempo restante: %llu segundos\n",
      (unsigned long long)((venceModo - ahora) / 1000)
  );
}

// =====================================================
// GENERAR IDENTIFICADOR DEL EVENTO
// =====================================================

String generarEventoId() {

  char id[33];

  for (size_t i = 0; i < 4; i++) {

    snprintf(
        id + i * 8,
        9,
        "%08lx",
        (unsigned long)esp_random()
    );
  }

  return String(id);
}

// =====================================================
// BUSQUEDA EN TODA LA CAPACIDAD DEL AS608
// =====================================================

uint8_t buscarRangoAsistencia(
    uint16_t inicio,
    uint16_t cantidad,
    uint16_t& slot
) {

  uint8_t orden[] = {
    FINGERPRINT_HISPEEDSEARCH,
    1,
    uint8_t(inicio >> 8),
    uint8_t(inicio),
    uint8_t(cantidad >> 8),
    uint8_t(cantidad)
  };

  while (sensorSerial.available()) {
    sensorSerial.read();
  }

  Adafruit_Fingerprint_Packet paquete(
      FINGERPRINT_COMMANDPACKET,
      sizeof(orden),
      orden
  );

  sensor.writeStructuredPacket(paquete);

  uint8_t tipo;
  uint8_t datos[256];

  uint16_t longitud;

  if (!leerPaquete(tipo, datos, longitud) ||
      tipo != FINGERPRINT_ACKPACKET ||
      !longitud) {

    return FINGERPRINT_PACKETRECIEVEERR;
  }

  if (datos[0] != FINGERPRINT_OK) {
    return datos[0];
  }

  if (longitud != 5) {
    return FINGERPRINT_PACKETRECIEVEERR;
  }

  slot = uint16_t(datos[1]) * 256 + datos[2];

  return slot >= inicio &&
         uint32_t(slot) < uint32_t(inicio) + cantidad
      ? FINGERPRINT_OK
      : FINGERPRINT_PACKETRECIEVEERR;
}

// =====================================================
// REINTENTAR EVENTO DE ASISTENCIA
// =====================================================

void reenviarAsistencia() {

  if (!asistenciaPendiente.length()) return;

  if (!relojValido() ||
      ahoraMs() >= venceAsistencia) {

    limpiarAsistencia();

    Serial.println(
        "Sin autorizacion: tiempo de espera agotado"
    );

    Serial.println(
        "Retira el dedo e intenta nuevamente"
    );

    return;
  }

  if (mqtt.connected() &&
      millis() - ultimoEnvioAsistencia >= 2500) {

    ultimoEnvioAsistencia = millis();

    mqtt.publish(
        TOPIC_EVENTOS,
        asistenciaPendiente.c_str(),
        false
    );
  }
}

// =====================================================
// PROCESAR IDENTIFICACION Y ASISTENCIA
// =====================================================

void procesarIdentificacion() {

  if (!modoId.length()) return;

  if (!relojValido() ||
      ahoraMs() >= venceModo) {

    detenerIdentificacion();

    return;
  }

  // El enrolamiento tiene prioridad.

  if (fase != SIN_CAPTURA ||
      !sensorDisponible ||
      !inventarioValido ||
      !mqtt.connected() ||
      asistenciaPendiente.length()) {

    return;
  }

  if (millis() - ultimaLectura < 100) return;

  ultimaLectura = millis();

  uint8_t imagen = sensor.getImage();

  if (imagen == FINGERPRINT_NOFINGER) {

    esperarRetiro = false;

    return;
  }

  if (imagen != FINGERPRINT_OK ||
      esperarRetiro) {

    return;
  }

  esperarRetiro = true;

  Serial.println();
  Serial.println("Dedo detectado");

  if (sensor.image2Tz(1) != FINGERPRINT_OK) {

    Serial.println("No se pudo procesar la imagen");

    return;
  }

  uint16_t slot = 0;

  uint8_t resultado = buscarRangoAsistencia(
      0,
      sensor.capacity,
      slot
  );

  if (resultado == FINGERPRINT_NOTFOUND &&
      capacidad == sensor.capacity &&
      slotsOcupados[capacidad]) {

    resultado = buscarRangoAsistencia(
        capacidad,
        1,
        slot
    );
  }

  if (resultado != FINGERPRINT_OK ||
      !slot ||
      slot > capacidad) {

    Serial.println(
        "Huella sin coincidencia utilizable o error de busqueda"
    );

    return;
  }

  Serial.printf(
      "Huella reconocida. Slot: %u\n",
      slot
  );

  // Crear evento de identificacion.
  // El backend decide si autoriza la asistencia.

  eventoAsistencia = generarEventoId();

  JsonDocument documento;

  documento["operacion"] = "IDENTIFICACION";
  documento["dispositivo_id"] = DISPOSITIVO_ID;
  documento["modo_id"] = modoId;
  documento["slot"] = slot;
  documento["evento_id"] = eventoAsistencia;

  serializeJson(
      documento,
      asistenciaPendiente
  );

  venceAsistencia = min(
      venceModo,
      ahoraMs() + uint64_t(15000)
  );

  ultimoEnvioAsistencia = millis();
  estadoPendiente = true;

  bool enviado = mqtt.publish(
      TOPIC_EVENTOS,
      asistenciaPendiente.c_str(),
      false
  );

  Serial.printf(
      "IDENTIFICACION | slot=%u | %s\n",
      slot,
      enviado
          ? "Esperando backend"
          : "Pendiente de reintento"
  );
}

// =====================================================
// RECEPCION DE MENSAJES MQTT
// =====================================================

String mensajeComando = "";
String mensajeRespuesta = "";

void recibirMqtt(
    char* topic,
    uint8_t* payload,
    unsigned int longitud
) {

  String mensaje;

  mensaje.reserve(longitud + 1);

  for (unsigned int i = 0; i < longitud; i++) {
    mensaje += (char)payload[i];
  }

  if (strcmp(topic, TOPIC_COMANDOS) == 0) {

    mensajeComando = mensaje;

  } else if (strcmp(topic, TOPIC_RESPUESTAS) == 0) {

    mensajeRespuesta = mensaje;
  }
}

// =====================================================
// PROCESAR COMANDOS DEL BACKEND
// =====================================================

void procesarComando() {

  if (!mensajeComando.length()) return;

  String mensaje = mensajeComando;

  mensajeComando = "";

  JsonDocument documento;

  if (deserializeJson(documento, mensaje)) {

    Serial.println("ERROR: comando JSON invalido");

    return;
  }

  String dispositivo =
      documento["dispositivo_id"] | "";

  if (dispositivo != DISPOSITIVO_ID) {

    return;
  }

  String operacion =
      documento["operacion"] | "";

  Serial.printf(
      "Comando MQTT recibido: %s\n",
      operacion.c_str()
  );

  if (operacion == "ENROLAR") {

    iniciarEnrolamiento(documento);

  } else if (operacion == "IDENTIFICAR") {

    iniciarIdentificacion(documento);

  } else if (operacion == "DETENER_IDENTIFICACION") {

    String id = documento["modo_id"] | "";

    if (id.length() && id == modoId) {

      detenerIdentificacion();
    }

  } else {

    Serial.println("Comando no reconocido");
  }
}

// =====================================================
// PROCESAR RESPUESTAS DEL BACKEND
// =====================================================

void procesarRespuesta() {

  if (!mensajeRespuesta.length()) return;

  String mensaje = mensajeRespuesta;

  mensajeRespuesta = "";

  JsonDocument documento;

  if (deserializeJson(documento, mensaje)) {
    return;
  }

  String dispositivo =
      documento["dispositivo_id"] | "";

  if (dispositivo != DISPOSITIVO_ID) return;

  String operacion =
      documento["operacion"] | "";

  String resultado =
      documento["resultado"] | "";

  // Confirmacion del enrolamiento.

  if (operacion == "ACUSE_ENROLAR") {

    String id = documento["captura_id"] | "";

    uint16_t slot = documento["slot"] | 0;

    if (id != capturaResultado ||
        slot != slotResultado) {

      return;
    }

    if (resultado == "ACEPTADO" ||
        resultado == "RECHAZADO") {

      resultadoPendiente = "";

      Serial.printf(
          "Acuse enrolamiento: %s\n",
          resultado.c_str()
      );

      if (resultado == "RECHAZADO") {

        Serial.println(
            "Revisar reconciliacion del slot fisico"
        );
      }
    }

  // Confirmacion del registro de asistencia.

  } else if (operacion == "RESULTADO_ASISTENCIA") {

    String id = documento["modo_id"] | "";

    String evento = documento["evento_id"] | "";

    if (id != modoId ||
        !id.length() ||
        !asistenciaPendiente.length() ||
        evento != eventoAsistencia ||
        ahoraMs() >= venceAsistencia) {

      return;
    }

    if (resultado == "AUTORIZADA") {

      if (!convertirFecha(
          documento["asistencia_en"] | ""
      )) {

        return;
      }

    } else if (resultado != "RECHAZADA" ||
               !documento["codigo"].is<const char*>()) {

      return;
    }

    limpiarAsistencia();

    if (resultado == "AUTORIZADA") {

      Serial.println();
      Serial.println("==============================");
      Serial.println("ASISTENCIA AUTORIZADA");
      Serial.println("Asistencia registrada por backend");
      Serial.println("==============================");

    } else {

      const char* codigo =
          documento["codigo"] | "DESCONOCIDO";

      Serial.println();
      Serial.println("==============================");

      Serial.printf(
          "ASISTENCIA RECHAZADA: %s\n",
          codigo
      );

      Serial.println("==============================");
    }

    Serial.println("Retira el dedo del sensor");
    Serial.println("Esperando siguiente estudiante...");
  }
}

// =====================================================
// CONEXION WIFI
// =====================================================

void conectarWiFi() {

  if (WiFi.status() == WL_CONNECTED) return;

  if (millis() - ultimoIntentoWiFi < 10000) return;

  ultimoIntentoWiFi = millis();

  Serial.println("Reconectando WiFi...");

  WiFi.reconnect();
}

// =====================================================
// CONEXION MQTT
// =====================================================

void conectarMQTT() {

  if (WiFi.status() != WL_CONNECTED) return;

  if (mqtt.connected()) return;

  if (millis() - ultimoIntentoMQTT <
      INTERVALO_RECONEXION) {

    return;
  }

  ultimoIntentoMQTT = millis();

  Serial.printf(
      "Conectando MQTT a %s:%u\n",
      MQTT_HOST,
      MQTT_PORT
  );

  bool conectado;

  if (strlen(MQTT_USER) > 0) {

    conectado = mqtt.connect(
        DISPOSITIVO_ID,
        MQTT_USER,
        MQTT_PASSWORD
    );

  } else {

    conectado = mqtt.connect(DISPOSITIVO_ID);
  }

  if (!conectado) {

    Serial.printf(
        "MQTT no conectado. Estado: %d\n",
        mqtt.state()
    );

    return;
  }

  Serial.println("MQTT conectado");

  bool comandos = mqtt.subscribe(
      TOPIC_COMANDOS,
      1
  );

  bool respuestas = mqtt.subscribe(
      TOPIC_RESPUESTAS,
      1
  );

  if (!comandos || !respuestas) {

    Serial.println(
        "ERROR al solicitar suscripciones"
    );

    mqtt.disconnect();

    return;
  }

  Serial.println("MQTT suscrito a comandos");
  Serial.println("MQTT suscrito a respuestas");

  estadoPendiente = true;

  Serial.println("Esperando comandos del backend...");
}

// =====================================================
// INICIALIZACION DEL ESP32
// =====================================================

void setup() {

  Serial.begin(115200);

  delay(1000);

  Serial.println();
  Serial.println("==============================");
  Serial.println("LABASSIST ESP32 + AS608 + MQTT");
  Serial.println("ENROLAMIENTO Y ASISTENCIA");
  Serial.println("==============================");

  setenv("TZ", "UTC0", 1);
  tzset();

  // Inicializar AS608.

  sensorSerial.begin(
      BAUD_SENSOR,
      SERIAL_8N1,
      PIN_RX,
      PIN_TX
  );

  sensor.begin(BAUD_SENSOR);

  sensorSerial.begin(
      BAUD_SENSOR,
      SERIAL_8N1,
      PIN_RX,
      PIN_TX
  );

  delay(300);

  sensorDisponible = sensor.verifyPassword();

  if (sensorDisponible) {

    Serial.println("AS608 conectado a 57600 baudios");

    if (sensor.getParameters() == FINGERPRINT_OK) {

      capacidad = min(
          (uint16_t)sensor.capacity,
          CAPACIDAD_MAXIMA
      );
    }

    Serial.printf(
        "Capacidad: %u slots\n",
        capacidad
    );

    actualizarInventario();

  } else {

    Serial.println("ERROR: AS608 no detectado");
  }

  // Inicializar WiFi.

  WiFi.mode(WIFI_STA);

  WiFi.setAutoReconnect(true);

  Serial.printf(
      "Conectando a WiFi: %s\n",
      WIFI_SSID
  );

  WiFi.begin(
      WIFI_SSID,
      WIFI_PASSWORD
  );

  uint32_t inicio = millis();

  while (WiFi.status() != WL_CONNECTED &&
         millis() - inicio < 20000) {

    Serial.print(".");
    delay(500);
  }

  Serial.println();

  if (WiFi.status() == WL_CONNECTED) {

    Serial.print("WiFi conectado. IP ESP32: ");
    Serial.println(WiFi.localIP());

  } else {

    Serial.println("WiFi pendiente de reconexion");
  }

  // Sincronizar reloj.

  configTime(
      0,
      0,
      "pool.ntp.org",
      "time.google.com"
  );

  Serial.println("Sincronizando reloj NTP...");

  // Configurar MQTT.

  mqtt.setServer(
      MQTT_HOST,
      MQTT_PORT
  );

  mqtt.setCallback(recibirMqtt);

  mqtt.setKeepAlive(30);
  mqtt.setSocketTimeout(3);

  if (!mqtt.setBufferSize(8192)) {

    Serial.println(
        "ERROR: buffer MQTT insuficiente"
    );
  }

  Serial.println("Setup finalizado");
  Serial.println("Iniciando ciclo principal");
}

// =====================================================
// CICLO PRINCIPAL
// =====================================================

void loop() {

  conectarWiFi();

  conectarMQTT();

  if (mqtt.connected()) {

    mqtt.loop();

    // Procesar comandos y respuestas.

    procesarComando();
    procesarRespuesta();

    // Publicar estado periodico.

    if (millis() - ultimoEstado >= INTERVALO_ESTADO ||
        (estadoPendiente &&
         millis() - ultimoEstado >= 1000)) {

      ultimoEstado = millis();

      publicarEstado();
    }

    // Reenviar resultado de enrolamiento
    // hasta recibir el acuse del backend.

    if (resultadoPendiente.length() &&
        millis() - ultimoReenvio >= 3000) {

      ultimoReenvio = millis();

      mqtt.publish(
          TOPIC_EVENTOS,
          resultadoPendiente.c_str(),
          false
      );

      Serial.println(
          "Reenviando resultado pendiente"
      );
    }
  }

  // Reintentar identificacion si falta respuesta.

  reenviarAsistencia();

  // Finalizar el modo cuando vence.

  if (modoId.length() &&
      relojValido() &&
      ahoraMs() >= venceModo) {

    detenerIdentificacion();
  }

  // El enrolamiento tiene prioridad.
  // Despues se retoma la identificacion.

  if (fase != SIN_CAPTURA) {

    procesarEnrolamiento();

  } else {

    procesarIdentificacion();
  }

  // Revisar disponibilidad del AS608.

  static uint32_t ultimaRevisionSensor = 0;

  if (fase == SIN_CAPTURA &&
      millis() - ultimaRevisionSensor >= 10000) {

    ultimaRevisionSensor = millis();

    sensorDisponible = sensor.verifyPassword();

    if (sensorDisponible) {

      actualizarInventario();

    } else {

      inventarioValido = false;
      estadoPendiente = true;

      Serial.println("AS608 no disponible");
    }
  }

  delay(10);
}