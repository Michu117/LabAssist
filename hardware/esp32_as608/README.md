# ESP32 + AS608 — configuración LabAssist

## Firmware

El sketch usa Arduino-ESP32 3.x, `Adafruit Fingerprint Sensor Library`,
`ArduinoJson` y el cliente MQTT del core Espressif. Captura dos muestras del
mismo dedo, valida el modelo, evita sobrescribir slots ocupados y solo informa
al backend mediante eventos MQTT con HMAC-SHA-256. El modelo matching permanece
en el AS608; no cargar ni ejecutar `LimpiarBaseDatos.ino` en un lector con datos
reales.

## Configuración local sin secretos versionados

Copia `labassist_secrets.example.h` como `labassist_secrets.h` junto al sketch
y completa únicamente en la copia local:

- SSID/clave de una LAN privada autorizada.
- URI MQTT `mqtts://` de un broker con TLS/ACL y un usuario restringido al ID
  del dispositivo.
- Certificado CA del broker y clave HMAC exclusiva del lector, también
  configurada externamente en `BIOMETRIA_CLAVES_JSON` del backend.
- La clave HMAC debe ser de 32 bytes (64 hex); no usar valores de ejemplo o
  fixture fuera de pruebas aisladas.

El sketch falla cerrado sin esos valores. No uses el broker anónimo de Docker,
MQTT sin TLS ni una Wi-Fi de perfil público. La IP del portátil depende de la
LAN autorizada; no codificar una IP observada en otra red. Si se usa el puente
USB temporal, es solo para pruebas locales y requiere el firmware/puente de
desarrollo compatibles; el firmware de producción usa MQTT/TLS directo.

## Cargar y revisar

Selecciona la placa ESP32 correspondiente en Arduino IDE/CLI, configura UART2
GPIO27 (RX) y GPIO26 (TX) según el cableado, compila y verifica el arranque por
serie a 115200 baudios. No activar borrado completo de flash. Comprueba que el
monitor informe conexión al AS608, lectura de capacidad e inventario, Wi-Fi y
broker TLS conectados, suscripciones y `ESTADO listo=true`. El estado `listo`
solo indica que el lector puede aceptar una operación; no acredita una huella.
