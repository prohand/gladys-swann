# Swann

Añada a Gladys las cámaras de su grabador Swann (NVR o DVR) o una cámara IP Swann: una imagen de cada cámara, detección de movimiento y alertas cuando una cámara deja de responder.

La integración se comunica **directamente con su grabador en la red de casa** (RTSP para las imágenes, ONVIF para el movimiento). No pasa por la nube de Swann ni por la app Swann Security: nada sale de su casa.

## Antes de empezar

- Asigne al grabador una **dirección IP fija** (reserva DHCP en su router).
- Anote el **usuario y la contraseña** del grabador (los mismos que en la app Swann o en el menú del grabador).
- Para la detección de movimiento, active **ONVIF** en los ajustes de red del grabador, y la detección de movimiento en las cámaras deseadas. Anote el puerto ONVIF (a menudo 80 u 8000).

## Instalación

1. En Gladys, abra **Integraciones** y luego la tienda de integraciones externas.
2. Busque **Swann** y haga clic en **Instalar**.
3. Espere a que arranque el contenedor: la integración aparece en la lista.

## Configuración

Abra la pestaña **Configuración** de la integración:

| Campo                     | Función                                                                                              |
| ------------------------- | ---------------------------------------------------------------------------------------------------- |
| Dirección del grabador    | IP o nombre de host del grabador o de la cámara, p. ej. `192.168.1.50`.                              |
| Usuario, contraseña       | Los del grabador.                                                                                    |
| Número de cámaras         | `0`: detección por ONVIF (1 cámara si ONVIF no responde). Si no, el número de canales que añadir.    |
| Detección de movimiento   | Escucha los eventos de movimiento ONVIF del grabador.                                                |
| Puerto ONVIF              | Indicado en los ajustes de red del grabador.                                                         |
| Puerto y ruta RTSP        | `554` y `/ch{channel2}/1` (flujo secundario, ligero) sirven para la mayoría de los grabadores Swann. |
| URL de captura (opcional) | Dirección HTTP de una imagen JPEG, usada en lugar de RTSP si se rellena.                             |
| Actualización de imágenes | Segundos entre dos imágenes de cada cámara (60 como mínimo).                                         |

En las rutas, `{channel}` es el número de canal (1, 2…), `{channel2}` el mismo con dos cifras (01, 02…) y `{host}` la dirección del grabador. Para el flujo principal, use `/ch{channel2}/0`.

Guarde y haga clic en **Probar la conexión**: el mensaje indica si ONVIF responde (modelo, número de canales) y si llega la imagen del canal 1.

## Uso

Cada canal se convierte en una cámara en la pestaña **Descubrimiento** de la integración (`Swann CH1`, `Swann CH2`…). Añada las que quiera y cámbieles el nombre: su identificador no depende del nombre.

Cada cámara tiene:

- una **imagen**, actualizada en el intervalo elegido, con cada movimiento y a petición (vista en directo del panel, «muéstrame la cámara» en el chat);
- un sensor de **movimiento** (0/1), alimentado por ONVIF, con historial.

## Escenas y paneles

### Disparadores

- **Movimiento detectado**: una cámara detectó movimiento (un evento por detección). Filtro: la cámara. Variables: `camera_name` (nombre de la cámara) y `channel` (número de canal).
- **Cámara en línea / sin conexión**: una cámara dejó de responder o vuelve a responder. Filtros: la cámara, el nuevo estado (`online` / `offline`). Variables: `status`, `camera_name`, `channel`.

Ejemplo: «Movimiento detectado en Jardín» → acción de Gladys «Enviar la imagen de una cámara» para recibir la imagen tomada en el momento del movimiento.

### Acciones

- **Tomar una captura**: captura una imagen reciente de una cámara y la publica (útil antes de «Enviar la imagen de una cámara»). Salida: `captured` (verdadero/falso).
- **Actualizar todas las cámaras**: captura una imagen de cada cámara. Salidas: `online_count` y `offline_count`.

### Widget «Cámaras Swann»

El widget del panel muestra cuántas cámaras están en línea, el movimiento en curso, la última imagen (de la cámara elegida en sus ajustes, si no de la última que vio movimiento), el estado de cada canal y un botón **Actualizar imágenes**.

## Solución de problemas

- **Sin imagen**: compruebe la dirección, el puerto RTSP y las credenciales; pruebe la ruta `/ch{channel2}/0`. Algunos modelos sirven `/ch{channel}/0` (sin cero inicial).
- **Sin movimiento**: ONVIF debe estar activado en el grabador, con el puerto correcto, y la detección de movimiento configurada en la cámara. «Probar la conexión» indica si ONVIF responde.
- **Cambiar la dirección** del grabador conserva las mismas cámaras cuando ONVIF da su número de serie; sin ONVIF, se crean cámaras nuevas.

## Ayuda

¿Una pregunta o un problema? Pregunte en el [foro de la comunidad Gladys](https://community.gladysassistant.com) o abra un issue en el [repositorio de GitHub](https://github.com/prohand/gladys-swann/issues).
