# mando-print-agent

Agente de impresión local para la plataforma Mando. Se ejecuta como un proceso Node.js en la máquina del punto de venta, conectándose al backend de Mando vía WebSocket y gestionando los trabajos de impresión en impresoras térmicas locales.

## Arquitectura

```
Backend Mando  ──WebSocket /print-agent──▶  mando-print-agent  ──TCP/Serial/Archivo──▶  Impresora térmica
```

El agente:
1. Autentica con un token `mpa_...` generado desde el panel de administración
2. Mantiene conexión persistente al namespace `/print-agent` del backend
3. Recibe trabajos `print:job` (RECEIPT o KITCHEN) con datos del pedido
4. Codifica el ticket en ESC/POS y lo envía a la impresora configurada
5. Responde con `print:result` indicando éxito o error

## Qué pasa cuando la impresora falla

La API manda cada ticket **una sola vez** y no se entera si falló, así que de no perderlo ni
duplicarlo se encarga la cola del agente (`src/cola.ts`), que se guarda en disco:

| Situación | Qué hace |
|---|---|
| Apagada, sin red, cable suelto, sin papel, tapa abierta: **seguro que no salió** | Espera y reintenta solo, en orden |
| Se cortó o se acabó el papel a mitad, o la PC se apagó imprimiendo: **quizá salió** | No reintenta. La ventana pregunta si salió |
| Más de 30 minutos en espera | Ya no sale solo; se puede imprimir a mano |
| Llega dos veces el mismo envío | Se imprime una vez |

Al reiniciar la PC, lo que esperaba se retoma. Una comanda reimpresa sale marcada
`** REIMPRESION **` para que cocina no la prepare dos veces. El historial lleva datos de
clientes: se borra a las 24 horas.

En red, el agente le pregunta el estado a la ticketera antes de mandar el ticket (`DLE EOT`) y
espera a que confirme que terminó (`GS r`). A la que no sabe contestar se le imprime sin preguntar.

**Lo que no detecta:** la falta de papel en una ticketera de red que no contesta, o por USB o
puerto COM. Ahí el agente sabe que recibió los datos, no que el papel salió.

En Mac, la impresora «Cable USB» va por el sistema de impresión de macOS (`src/impresora-de-mac.ts`).
Tiene que estar agregada en Ajustes del Sistema → Impresoras y escáneres. Apagada, el ticket no se
queda en la cola de macOS: vuelve a la del agente.

## Actualizaciones

Desde la 1.5.0 la app se actualiza sola desde GitHub Releases. Se instala con una hora sin
tickets y la ventana cerrada, al salir de la app, o con «Actualizar ahora». Las versiones
anteriores no se actualizan solas: hay que instalar la 1.5.0 encima, una vez.

En Mac no se actualiza sola: macOS lo exige firmada con un certificado de Apple (Developer ID).

## Instalación

### Opción recomendada: app de escritorio

Descarga el instalador desde GitHub Releases:

- Windows: `mando-print-agent-windows-x64-setup.exe`
- macOS Intel: `mando-print-agent-macos-x64.dmg`
- macOS Apple Silicon: `mando-print-agent-macos-arm64.dmg`
- Linux: `mando-print-agent-linux-x64.AppImage`

En Mac, arrastra la app a Aplicaciones. Como no está firmada, la primera vez macOS la bloquea: ábrela
desde Ajustes del Sistema → Privacidad y seguridad → «Abrir igualmente». Si imprime por red, acepta el
permiso de red local.

Abre la app, pega tu token `mpa_...`, configura la impresora y guarda. La app reinicia el agente automáticamente.

### Opción manual: repo y scripts

```bash
npm install
cp .env.example .env
# Editar .env con tu token y configuración de impresora
npm run dev
```

También puedes usar:

- `start.bat` en Windows
- `start.sh` en macOS/Linux

Para producción manual:
```bash
npm run build
npm start
```

## Configuración (`.env`)

| Variable | Requerida | Descripción | Valor por defecto |
|----------|-----------|-------------|-------------------|
| `MANDO_AGENT_TOKEN` | ✅ | Token generado en el panel de Ajustes → Impresoras → Agente | — |
| `MANDO_BACKEND_URL` | ✅ | URL del backend Mando (sin barra final) | — |
| `PRINTER_LABEL` | | Cómo se llama la impresora en el panel, ej. `Caja` | `Principal` |
| `PRINTER_TYPE` | | Tipo de transporte: `network`, `serial`, `windows`, `file` | `network` |
| `PRINTER_HOST` | Si `network` | IP de la impresora en red | — |
| `PRINTER_PORT` | | Puerto TCP | `9100` |
| `PRINTER_NAME` | Si `windows` | Nombre exacto de la impresora en Windows | — |
| `SERIAL_PATH` | Si `serial` | Puerto serie, ej. `COM3` o `/dev/usb/lp0` | — |
| `SERIAL_BAUD_RATE` | | Velocidad del puerto serie | `9600` |
| `PRINTER_FILE_PATH` | Si `file` | Ruta del archivo de salida (pruebas) | — |
| `PAPER_WIDTH` | | Ancho del papel: `58mm` o `80mm` | `80mm` |
| `PRINTER2_*` … `PRINTER4_*` | | Más impresoras en el mismo equipo (ver abajo) | — |
| `HEARTBEAT_INTERVAL_MS` | | Intervalo de latido con el servidor | `25000` |
| `LOG_LEVEL` | | Verbosidad: `debug`, `info`, `warn`, `error` | `info` |

## Ejemplos de configuración

### Impresora de red (Ethernet/WiFi)
```env
MANDO_AGENT_TOKEN=mpa_xxxxxxxxxxxx.yyyyyyyyyyyyyyyyyyy
MANDO_BACKEND_URL=https://api.mando.app
PRINTER_TYPE=network
PRINTER_HOST=192.168.1.100
PRINTER_PORT=9100
PAPER_WIDTH=80mm
```

No necesita driver, pero sí estar en la misma red que la PC. Si no responde:

1. Imprime su ticket de autoprueba: ahí sale su IP. `192.168.8.x` y `192.168.100.x` no se ven entre sí.
2. Comprueba el puerto: `Test-NetConnection <ip> -Port 9100`.
3. La IP se cambia en su página, `http://<ip>/`, y se aplica al reiniciarla. Al llevarla a otro local
   casi siempre hay que cambiarla; en algunos modelos el DHCP se apaga solo al recibir la primera IP.
4. Reserva la IP en el router, para que no se la dé a otro equipo.

La guía completa, con cómo probar un ticket en papel, está en `docs/ticketeras-y-agente.md` de
mando-platform (privado).

### Impresora USB/Serie (Windows)
```env
MANDO_AGENT_TOKEN=mpa_xxxxxxxxxxxx.yyyyyyyyyyyyyyyyyyy
MANDO_BACKEND_URL=https://api.mando.app
PRINTER_TYPE=serial
SERIAL_PATH=COM3
SERIAL_BAUD_RATE=9600
PAPER_WIDTH=58mm
```

### Impresora USB instalada como impresora de Windows
La mayoría de las térmicas USB baratas no aparecen como puerto COM: se instalan con su driver como una impresora normal. Para esas:
```env
PRINTER_TYPE=windows
PRINTER_NAME=POS-80C          # el nombre EXACTO de «Dispositivos e impresoras»
PAPER_WIDTH=80mm
```

El agente manda los bytes crudos (ESC/POS) al spooler de Windows con el tipo de datos RAW.
Para eso mantiene **un PowerShell residente** (oculto) que compila el código de `winspool`
una sola vez al abrir la app y recibe los tickets por stdin. Antes lanzaba un PowerShell
nuevo por ticket: medido, entre 1,2 y 2,5 s de mediana por ticket (hasta 5,5 s el primero)
solo en arrancar y compilar; ahora son ~7 ms. El proceso se cierra solo al reiniciar el
agente o salir de la app, y si no se puede usar el residente (directiva de PowerShell,
antivirus) el agente vuelve al modo de un PowerShell por ticket sin perder tickets.

Los tickets se imprimen **de a uno y en el orden en que llegan** (la comanda y el
comprobante de un cobro ya no compiten por la impresora), y el log dice cuánto tardó cada
parte: `impreso correctamente (codificar 4 ms · imprimir 9 ms)`.

Para medir en el local, con la impresora instalada (imprime de verdad, un ticket por medición):
```bash
npx ts-node --transpile-only scripts/medir-impresion.ts "POS-80C"
```
Sin nombre usa una impresora inexistente y mide solo el sobrecosto fijo, sin gastar papel.

### Dos impresoras o más en el mismo equipo
Hasta cuatro. La primera es la **principal** y usa las claves de siempre; las demás llevan
su número (`PRINTER2_`, `PRINTER3_`, `PRINTER4_`) y se activan al poner su `TYPE`. Cada una
puede ser de un tipo distinto, por ejemplo la de la caja por USB y la de la barra por red:
```env
PRINTER_LABEL=Caja
PRINTER_TYPE=windows
PRINTER_NAME=POS-80C
PAPER_WIDTH=80mm

PRINTER2_LABEL=Barra
PRINTER2_TYPE=network
PRINTER2_HOST=192.168.1.50
PRINTER2_PORT=9100
PRINTER2_PAPER_WIDTH=58mm
```

Aquí solo se dice **cómo se llega** a cada una. **Qué sale en cuál** se elige en el panel
(Configuración → Impresoras y tickets, en la ficha del equipo), por categoría de la carta:
lo que no está marcado sale en la principal, y en el panel se elige también cuál da la cuenta,
el comprobante y el cierre de caja.

Cada impresora tiene su propia cola en disco: si la de la barra está apagada, la de la caja sigue
y los tickets de la barra esperan. Una mal configurada no tumba el agente: lo suyo espera hasta
que se corrija. Si se quita una impresora, lo que esperaba en ella sale por la principal.

### Modo archivo (desarrollo/pruebas)
```env
MANDO_AGENT_TOKEN=mpa_xxxxxxxxxxxx.yyyyyyyyyyyyyyyyyyy
MANDO_BACKEND_URL=http://localhost:3001
PRINTER_TYPE=file
PRINTER_FILE_PATH=./output.bin
```

## Logo en los tickets

Si el diseño del ticket lleva «Logo», el agente baja la imagen del negocio de la dirección que
manda la API, la pasa a blanco y negro y la imprime arriba. La baja una sola vez y la guarda
mientras la app está abierta. Sin internet, o si no es un PNG ni un JPG, el ticket sale igual,
sin logo. Solo la app de escritorio sabe leer la imagen: por consola (`npm start`) no hay logo.

## Desarrollo

```bash
npm run dev      # ts-node-dev con recarga automática
npm test         # Tests unitarios con Vitest
npm run lint     # Verificación de tipos TypeScript
npm run electron:build && node tests/e2e/app.mjs   # La app real, con Mando e impresora de mentira
npm run build    # Compilar a dist/
npm run dist     # Generar instaladores Electron en release/
```

### Publicar una versión

```bash
npm version X.Y.Z --no-git-tag-version   # commit «chore(release): X.Y.Z» y a main
git tag -a vX.Y.Z -F notas.md            # el mensaje son las notas del release
git push origin vX.Y.Z
```

GitHub Actions arma el instalador, prueba la app empaquetada, la actualización desde la versión
publicada y la actualización automática; solo entonces publica.

**Sube también los dos `.dmg`** (`gh release upload vX.Y.Z release/*.dmg`): GitHub Actions no los arma, y
el panel los enlaza por «última versión». Si faltan, la descarga para Mac da 404.

Sin GitHub Actions, lo mismo con Docker:

```bash
docker build --target instalador --output release-docker .      # el instalador
docker build --target prueba -t mando-print-agent-prueba .      # app empaquetada y actualizaciones
docker run --rm --init --shm-size=1g mando-print-agent-prueba
```

En un Mac con Apple Silicon esa imagen no sirve: Rosetta no ejecuta programas de 32 bits y Wine se
cae. El instalador se arma sin contenedor, y la app se prueba con el Electron del Mac:

```bash
npm run electron:build
npx electron-builder --win --x64 -c electron-builder.config.ts --publish never -c.npmRebuild=false
node tests/e2e/app.mjs
```

En un Windows con **Control inteligente de aplicaciones**, `npm run dist` no funciona: bloquea
los `.exe` sin firma.

Los DMG se arman en un Mac:

```bash
npm run electron:build
npx electron-builder --mac --arm64 --x64 -c electron-builder.config.ts --publish never -c.npmRebuild=false
```

## Generación de token

1. En el panel de Mando: **Configuración → Impresoras y tickets → Mando Print Agent**
2. Clic en **Generar código**
3. Copiar el token generado (solo se muestra una vez)
4. Pegarlo en `MANDO_AGENT_TOKEN` del `.env`

## Estructura del proyecto

```
src/
  config.ts    Carga y valida variables de entorno
  escpos.ts    Codificación ESC/POS de tickets (puerto del frontend)
  printer.ts   Transports: NetworkPrinter, SerialPrinter, WindowsPrinter, FilePrinter
  windows-host.ts  PowerShell residente de WindowsPrinter (protocolo por stdin)
  agent.ts     Cliente WebSocket + gestión de trabajos de impresión
  impresora-de-red.ts   TCP 9100: pregunta si está lista y espera a que termine
  impresora-de-mac.ts   La agregada en un Mac (USB), por `lp`
  cola.ts      Cola en disco: orden, reintentos, vencimiento y reimpresión
  errores-impresion.ts  ¿Pudo salir el papel? De eso depende reintentar o preguntar
  explicar.ts  Del error técnico a qué pasó y qué hacer
  config-archivo.ts     Escribe el `.env` sin romper comentarios ni nombres con `#`
  index.ts     Punto de entrada, banner, arranque y apagado limpio
electron/      Proceso principal, bandeja, actualizador y puente con la ventana
ui/            La ventana (React), con los tokens de Mando Business
```
