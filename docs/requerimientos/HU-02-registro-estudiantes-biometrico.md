# HU-02: Registro de Estudiantes con Captura Biométrica

| Campo | Detalle |
| --- | --- |
| **Número** | HU-02 |
| **Usuario** | Estudiante |
| **Nombre de historia** | Registro de Estudiantes con Captura Biométrica |
| **Entrega asignada** | MMR-02 |
| **Clase de servicio** | Estándar |

## Historia de usuario

Como estudiante de la UNL quiero registrar mis datos personales y mi huella dactilar en la plataforma.

## Descripción

El registro captura nombres, apellidos, número de cédula y correo. El administrador o el sistema asigna una contraseña temporal que el estudiante deberá cambiar en su primer inicio de sesión. Durante el registro, se activa el sensor biométrico para realizar dos capturas independientes del mismo dedo, retirándolo entre ambas; el AS608 valida la correspondencia y genera el modelo en su memoria.

## Criterios de aceptación

### Registro exitoso con huella y clave temporal

**Dado** que se ingresan datos válidos de un estudiante y se colocan correctamente las dos capturas del mismo dedo en el lector, **cuando** se envía el formulario de registro, **entonces** el sistema crea la cuenta, asigna la clave temporal, registra únicamente la referencia HMAC de la plantilla y la asociación autenticada de la huella, y responde con `201 Created`.

### Cambio obligatorio de contraseña temporal

**Dado** que un estudiante inicia sesión por primera vez con su clave temporal, **cuando** ingresa sus credenciales en la pantalla de Login, **entonces** el sistema lo redirige obligatoriamente a la pantalla de **Cambio de Contraseña** antes de permitirle el acceso al Dashboard.

## Consideraciones técnicas

- El sensor AS608 se conectará mediante la placa ESP32.
- La ESP32 deberá recibir la orden de captura y enviar al backend el resultado mediante MQTT.
- No se debe almacenar una imagen cruda de la huella ni la plantilla biométrica del sensor, en PostgreSQL ni en almacenamiento auxiliar. El enrolamiento envía la plantilla de forma transitoria por MQTT para que el backend calcule una referencia HMAC-SHA256 con `BIOMETRIA_HMAC_PLANTILLA`; la base solo conserva el digest, su versión y la MAC de asociación firmada con `BIOMETRIA_HMAC_ASOCIACION`.
- La cuenta del estudiante debe quedar vinculada con su enrolamiento (dispositivo, slot, referencia y MAC de asociación), no solo con un identificador de slot. La identificación final la realiza el AS608 por comparación de características; las referencias HMAC no sustituyen al matcher biométrico.
- El enrolamiento exige dos capturas independientes del mismo dedo; el firmware descarta capturas que no coinciden y verifica el slot antes de almacenar el modelo.
- Las claves HMAC son secretos de despliegue, distintas entre propósitos y versionadas. Si faltan, el sistema rechaza la captura con `503 BIOMETRIA_NO_CONFIGURADA` y no escribe la huella.
- La revocación marca la referencia como `REVOCADA`; no borra el modelo físico del AS608. Un reenrolamiento reemplaza la referencia solo después de una captura válida y conserva la anterior hasta confirmar. El modelo previo puede seguir ocupando un slot del sensor.
- La clave temporal debe almacenarse únicamente como hash y debe marcar la cuenta para exigir su cambio en el primer inicio de sesión.
- La implementación deberá actualizar el modelo actual, donde `estudiante.huella` permanece en `NULL` durante MMR-01.

## Dependencias

- Sensor biométrico AS608.
- Placa ESP32.
- Comunicación ESP32-backend.
- Endpoint de registro de estudiantes.
- Referencia HMAC de la plantilla y MAC de asociación de la huella (sin plantilla persistida).
- Flujo de cambio obligatorio de contraseña temporal.
