# HU-11: Acceso estudiantil por huella y selección de PC

| Campo | Detalle |
| --- | --- |
| **Número** | HU-11 |
| **Usuario** | Estudiante |
| **Nombre de historia** | Acceso al laboratorio sin login estudiantil |
| **Entrega asignada** | MMR-04 |
| **Clase de servicio** | Fecha Fija |
| **Fecha de Entrada a Cola de Listo** | 30/11/2026 |
| **Fecha de Finalización** | DD/MM/AAAA |

## Historia de usuario

Como estudiante que ingresa al laboratorio de computación quiero identificarme colocando mi huella en el sensor de la entrada y seleccionar una computadora disponible para registrar mi ingreso sin utilizar usuario ni contraseña.

## Descripción

El registro del estudiante y de su huella se mantiene sin cambios y continúa realizándose mediante HU-02 por un Técnico Docente. Para el acceso diario, el estudiante no utiliza login con usuario y contraseña.

La pantalla de entrada funciona como un **dashboard estudiantil en modo kiosco**. El estudiante coloca su huella, el AS608 identifica localmente el modelo biométrico y la ESP32 envía al backend únicamente el identificador del lector y el `slot` encontrado. El backend relaciona ese `slot` con el estudiante enrolado, notifica su identificación al dashboard y muestra las computadoras disponibles para que el estudiante seleccione una. Este flujo reemplaza completamente la reserva previa de PC.

Al confirmar la selección, el backend registra la asistencia y asigna la PC de forma atómica. La PC pasa a estado **Ocupada** mientras exista la ocupación vigente. El login tradicional se conserva únicamente para el Técnico Docente y otros roles administrativos autorizados.

Durante las pruebas debe existir un botón visible para abrir el dashboard estudiantil desde la interfaz del Técnico Docente. Al presionarlo, se cambia a la pantalla de acceso, se activa el modo de identificación del lector y la interfaz queda esperando una huella.

## Criterios de aceptación

### Registro de estudiantes sin cambios

**Dado** que el Técnico Docente registra un estudiante mediante HU-02, **cuando** completa sus datos y la captura biométrica, **entonces** el sistema conserva la cuenta, la plantilla y la relación entre el estudiante, el lector y el `slot` asignado sin requerir cambios en el flujo de registro.

### Identificación directa sin login estudiantil

**Dado** que la pantalla se encuentra en el dashboard estudiantil y el lector está disponible, **cuando** un estudiante previamente enrolado coloca su huella, **entonces** el AS608 compara la huella contra los modelos almacenados localmente, identifica el `slot` coincidente y la ESP32 envía el evento firmado por MQTT sin solicitar usuario ni contraseña.

### Identificación no encontrada

**Dado** que la huella no tiene coincidencia en el lector, **cuando** termina la búsqueda, **entonces** el sistema muestra un mensaje de huella no registrada, no revela datos de otros estudiantes y vuelve a esperar una nueva lectura.

### Dashboard estudiantil de selección

**Dado** que el backend identifica correctamente al estudiante, **cuando** responde al dashboard, **entonces** la pantalla muestra únicamente las computadoras disponibles del laboratorio activo y permite seleccionar una PC sin mostrar formularios de login ni datos de otros estudiantes.

### Registro atómico de asistencia y PC ocupada

**Dado** que el estudiante identificado selecciona una PC disponible, **cuando** confirma la selección, **entonces** el backend registra la asistencia y la ocupación en una sola transacción, impide que otra solicitud concurrente seleccione la misma PC y la interfaz muestra la PC como ocupada.

### PC no disponible

**Dado** que una PC fue ocupada por otro estudiante entre la carga del dashboard y la confirmación, **cuando** el estudiante intenta seleccionarla, **entonces** el backend rechaza la operación, conserva los datos existentes y solicita seleccionar otra PC disponible.

### Actualización en tiempo real del dashboard

**Dado** que el dashboard estudiantil está conectado al backend, **cuando** el backend recibe por MQTT la identificación de un estudiante o cambia la disponibilidad de una PC, **entonces** publica un evento por WebSocket únicamente al dashboard del kiosco para actualizar la pantalla sin recargarla ni consultar directamente el broker MQTT.

### Modo de pruebas

**Dado** que un Técnico Docente inició sesión, **cuando** presiona el botón de pruebas de acceso estudiantil, **entonces** el sistema abre el dashboard estudiantil, activa el modo de identificación del lector y deja la pantalla esperando una huella.

### Finalización y retorno al kiosco

**Dado** que el estudiante selecciona una PC o que transcurre el tiempo máximo sin selección, **cuando** finaliza el flujo, **entonces** el dashboard limpia la identidad temporal, deja de mostrar información del estudiante y vuelve al estado de espera para el siguiente estudiante.

### Acceso administrativo

**Dado** que se requiere administrar usuarios, laboratorios o incidencias, **cuando** se intenta acceder a esas funciones, **entonces** el sistema mantiene el login tradicional y exige autenticación de Técnico Docente o del rol administrativo autorizado.

## Consideraciones técnicas

- La comparación biométrica se realiza localmente dentro del AS608. En esta iteración no se envía la plantilla ni una imagen de la huella para hacer una búsqueda 1:N en PostgreSQL.
- El `slot` es la posición de la plantilla dentro de la memoria del AS608. PostgreSQL mantiene la relación `dispositivo_id + slot -> estudiante` en `huella_estudiante`.
- La ESP32 envía por MQTT eventos pequeños de identificación, por ejemplo `dispositivo_id`, `modo_id`, `evento_id` y `slot`. Los eventos deben conservar la firma HMAC del contrato MQTT actual.
- La plantilla biométrica se almacena como actualmente define HU-02. El cifrado o hash SHA-256 de la plantilla queda fuera del alcance de HU-11 y se planifica para una iteración posterior.
- La selección de PC y el registro de asistencia deben exponerse mediante un endpoint REST transaccional. MQTT se utiliza para la comunicación con la ESP32, no para que el navegador consulte directamente al broker.
- WebSocket debe utilizarse únicamente entre el backend y el dashboard del kiosco para notificar la identificación recibida por MQTT, actualizar la lista de PCs disponibles y limpiar el flujo al finalizar. Esto evita sondeos frecuentes, reduce el tiempo de respuesta percibido y mantiene el broker MQTT fuera del navegador. La selección confirmada sigue realizándose mediante REST para conservar validación, autorización y control transaccional.
- La conexión WebSocket debe estar asociada a la estación kiosco y no debe transmitir plantillas biométricas, contraseñas ni datos de otros estudiantes. Si se interrumpe, el dashboard debe mostrar el estado de desconexión y recuperar la disponibilidad mediante una consulta REST al reconectarse.
- El dashboard debe tener un tiempo de espera de identificación y selección. Al vencer, debe limpiar la identidad temporal y volver al modo kiosco.
- La identidad del estudiante no debe quedar en la URL, en `localStorage` ni en un token reutilizable por el kiosco.
- La confirmación debe bloquear la PC y volver a comprobar disponibilidad dentro de la transacción para evitar carreras entre estudiantes.
- No existe una etapa de reserva previa de PC en este flujo. El backend debe permitir únicamente la asignación de una PC disponible y volver a comprobar su disponibilidad dentro de la transacción.

## Dependencias

- Sensor biométrico AS608 y placa ESP32 operativos en la entrada del laboratorio.
- Firmware ESP32 compatible con el contrato MQTT firmado.
- Comunicación ESP32-backend mediante MQTT.
- Enrolamiento biométrico previo de estudiantes mediante HU-02.
- Relación persistida entre lector, `slot` y estudiante.
- Inventario de laboratorios y computadoras.
- Endpoint de identificación biométrica por `slot`.
- Endpoint transaccional de asignación de PC y registro de asistencia.
- Dashboard estudiantil en modo kiosco.
- Canal WebSocket entre el backend y el dashboard del kiosco.
- Login tradicional conservado para Técnico Docente y roles administrativos.
