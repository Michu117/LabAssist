# Pruebas de extremo a extremo

Levantan PostgreSQL y Mosquitto en contenedores temporales y los servicios en puertos propios. No usan los datos de desarrollo. Simulan el ESP32 con AS608 (mensajes MQTT firmados) y Gmail; no prueban el firmware.

Requisitos: Docker, Node.js 22, `npm install` aquí y en cada carpeta de `apps/`, y Google Chrome para la interfaz.

```bash
node ejecutar.js     # flujo completo por API, MQTT y WebSocket
node fallos.js       # caída de auth
node interfaz.js     # interfaz con Chrome
```

Para comparar con la versión anterior, que incluía el login en el backend, prepara una copia del commit `ae5de82` con sus dependencias instaladas:

```bash
node ejecutar.js --monolito COPIA/apps/backend --guardar antes.json
node ejecutar.js --guardar despues.json
diff antes.json despues.json                      # sin diferencias
node fallos.js --monolito COPIA/apps/backend      # añade la migración de cuentas
node interfaz.js --monolito COPIA/apps
```
