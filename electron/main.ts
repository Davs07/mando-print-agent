import { app, BrowserWindow, ipcMain, Menu, nativeImage, nativeTheme, Notification, shell, Tray } from 'electron'
import * as path from 'path'
import * as fs from 'fs'
/**
 * ⚠️ Estos se importan de forma estática A PROPÓSITO: con `require('../src/…')`
 * rollup los dejaba fuera del bundle y la app empaquetada no los encontraba.
 * Ninguno lee `process.env` al importarse.
 */
import { loadConfig } from '../src/config'
import { crearImpresoras, type Printer } from '../src/printer'
import { PrintAgent } from '../src/agent'
import { claveDeImpresora, nombreDeImpresora, puestosEnUso } from '../src/claves-de-impresora'
import { rgbaDesdeBgraPremultiplicado, type DecodificarImagen } from '../src/logo'
import { conValores, hayToken, leerValores } from '../src/config-archivo'
import { explicarFallo } from '../src/explicar'
import { mensajeDe } from '../src/errores-impresion'
import { iniciarActualizador, type Actualizador } from './actualizador'
import type {
  EstadoDeActualizacion,
  EstadoDeConexion,
  EstadoDeLaApp,
  ImpresoraEnPantalla,
  Respuesta,
  Valores,
} from './ipc-types'

/**
 * La ventana es texto y una lista: no necesita la GPU. Sin ella hay un proceso
 * menos y se evitan las ventanas en negro de los drivers viejos de vídeo.
 */
app.disableHardwareAcceleration()
// Sin esto Windows no enseña las notificaciones de la app instalada.
app.setAppUserModelId('com.mando.print-agent')

// ─── Rutas ────────────────────────────────────────────────────────────────────

/**
 * Dónde vive el `.env` con el token y los datos de la impresora.
 *
 * ⚠️ Empaquetado va en `userData`, NO en la carpeta del programa. Antes se
 * guardaba en `process.resourcesPath` y eso rompía de dos formas:
 *
 * - La config se **borraba en cada actualización o reinstalación**, porque el
 *   instalador reemplaza esa carpeta entera. El local tenía que volver a
 *   escribir el token y la IP de la impresora cada vez.
 * - Si el usuario cambiaba el directorio de instalación a `Program Files`
 *   (el instalador lo permite: `allowToChangeInstallationDirectory`), escribir
 *   ahí exige permisos de administrador y `config:save` fallaba con `EPERM`,
 *   así que la configuración **no se podía guardar nunca**.
 */
function getEnvPath(): string {
  return app.isPackaged
    ? path.join(app.getPath('userData'), '.env')
    : path.join(app.getAppPath(), '.env')
}

/**
 * La plantilla con los valores por defecto.
 *
 * ⚠️ Empaquetada vive en `process.resourcesPath` porque así la copia
 * `extraResources`. El código anterior la buscaba en `app.getAppPath()`, que
 * empaquetado es `resources/app.asar`: nunca coincidían y el bootstrap de
 * valores por defecto no se ejecutaba jamás.
 */
function getExamplePath(): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, '.env.example')
    : path.join(app.getAppPath(), '.env.example')
}

/**
 * Rescata la configuración de instalaciones anteriores, que la guardaban dentro
 * de la carpeta del programa. Sin esto, actualizar el agente dejaría al local
 * sin token y sin imprimir hasta que alguien lo reconfigure a mano.
 */
function migrarConfigAntigua(): void {
  if (!app.isPackaged) return

  const destino = getEnvPath()
  if (fs.existsSync(destino)) return

  const origen = path.join(process.resourcesPath, '.env')
  if (!fs.existsSync(origen)) return

  try {
    fs.copyFileSync(origen, destino)
  } catch {
    // Si no se puede migrar se sigue con la config vacía: el usuario la vuelve
    // a introducir, que es el comportamiento que ya había.
  }
}

/** Preferencias que no son del usuario: qué avisos ya vio y cómo hay que arrancar. */
interface Marcas {
  avisoDeBandeja?: boolean
  arrancarOculta?: boolean
}
const rutaDeMarcas = () => path.join(app.getPath('userData'), 'marcas.json')

function leerMarcas(): Marcas {
  try {
    return (JSON.parse(fs.readFileSync(rutaDeMarcas(), 'utf8')) as Marcas) ?? {}
  } catch {
    return {}
  }
}

function ponerMarcas(cambios: Marcas): void {
  try {
    fs.writeFileSync(rutaDeMarcas(), JSON.stringify({ ...leerMarcas(), ...cambios }))
  } catch {
    // Como mucho se repite un aviso.
  }
}

function leerEnv(): Valores {
  try {
    return leerValores(fs.readFileSync(getEnvPath(), 'utf8'))
  } catch {
    return {}
  }
}

// ─── Estado ───────────────────────────────────────────────────────────────────

let agent: PrintAgent | null = null
let abiertas: Printer[] = []
let mainWindow: BrowserWindow | null = null
let tray: Tray | null = null
let actualizador: Actualizador | null = null

let conexion: { estado: EstadoDeConexion; detalle?: string } = { estado: 'conectando' }
let impresoras: ImpresoraEnPantalla[] = impresorasDe({})
let actualizacion: EstadoDeActualizacion = { estado: 'ninguna' }
let ultimaActividad = Date.now()

function estadoActual(): EstadoDeLaApp {
  return {
    version: app.getVersion(),
    conexion,
    impresoras,
    tickets: agent?.tickets() ?? [],
    actualizacion,
    iniciarConWindows: iniciaConWindows(),
  }
}

/** Una sola frase para la bandeja: es lo único que se ve con la ventana cerrada. */
function resumenCorto(): string {
  if (conexion.estado === 'sin_configurar') return 'falta configurarlo'
  if (conexion.estado === 'error') return 'revisa la configuración'
  if (conexion.estado === 'rechazado') return 'código no aceptado'
  const falla = impresoras.find((i) => i.estado === 'falla')
  if (falla) {
    const n = agent?.enEspera(falla.id) ?? 0
    const cual = impresoras.length > 1 ? `«${falla.nombre}»` : 'la impresora'
    return n > 0 ? `${cual} no responde (${n} en espera)` : `${cual} no responde`
  }
  if (conexion.estado === 'conectado') return 'listo para imprimir'
  return conexion.estado === 'conectando' ? 'conectando…' : 'sin conexión con Mando'
}

let avisoPendiente = false
/** Junta los cambios de un mismo instante en un solo envío. */
function avisarCambio(): void {
  if (avisoPendiente) return
  avisoPendiente = true
  setImmediate(() => {
    avisoPendiente = false
    refrescarBandeja()
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('estado', estadoActual())
  })
}

function notificar(titulo: string, cuerpo: string): void {
  // Con la ventana delante ya lo está viendo.
  if (mainWindow?.isFocused() || !Notification.isSupported()) return
  const aviso = new Notification({ title: titulo, body: cuerpo })
  aviso.on('click', () => mostrarVentana())
  aviso.show()
}

// ─── Ventana ──────────────────────────────────────────────────────────────────

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 860,
    height: 680,
    minWidth: 620,
    minHeight: 520,
    title: 'Mando Print Agent',
    // El mismo fondo de la página: así no parpadea al abrir.
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0b1020' : '#fbfcfe',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })

  // La ventana solo enseña lo suyo: ni navega ni abre otras.
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  mainWindow.webContents.on('will-navigate', (e) => e.preventDefault())

  /**
   * La X cierra la ventana de verdad, pero el agente sigue en la bandeja. Antes
   * solo se escondía, y su proceso se quedaba ocupando memoria todo el día para
   * no enseñar nada.
   */
  mainWindow.on('closed', () => {
    mainWindow = null
    if (saliendoDeVerdad || leerMarcas().avisoDeBandeja) return
    ponerMarcas({ avisoDeBandeja: true })
    notificar('Mando sigue imprimiendo', 'Lo encuentras junto al reloj.')
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    void mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'))
  }
}

function mostrarVentana(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow()
    return
  }
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
}

// ─── Ciclo de vida del agente ─────────────────────────────────────────────────

let arranque: Promise<void> = Promise.resolve()

/**
 * Un arranque detrás de otro. Dos a la vez (guardar y reiniciar seguidos) dejaban
 * dos agentes conectados, y cada ticket salía dos veces.
 */
function startAgent(): Promise<void> {
  arranque = arranque.then(arrancarAgente, arrancarAgente)
  return arranque
}

async function pararAgente(maximoMs?: number): Promise<void> {
  const anterior = agent
  agent = null
  if (anterior) await anterior.detener(maximoMs)
  anterior?.removeAllListeners()
  for (const impresora of abiertas) impresora.close?.()
  abiertas = []
}

/** El logo del ticket: Electron ya sabe leer PNG y JPG, sin una dependencia más. */
const decodificarImagen: DecodificarImagen = (bytes) => {
  const imagen = nativeImage.createFromBuffer(Buffer.from(bytes))
  if (imagen.isEmpty()) return null
  const { width, height } = imagen.getSize()
  return { rgba: rgbaDesdeBgraPremultiplicado(imagen.toBitmap()), ancho: width, alto: height }
}

const ESTADO_DE_CONEXION: Record<string, EstadoDeConexion> = {
  connecting: 'conectando',
  connected: 'conectado',
  disconnected: 'sin_conexion',
  error: 'sin_conexion',
  rejected: 'rechazado',
}

async function arrancarAgente(): Promise<void> {
  await pararAgente()

  const env = leerEnv()
  impresoras = impresorasDe(env)
  if (app.isPackaged && !hayToken(env)) {
    conexion = { estado: 'sin_configurar' }
    avisarCambio()
    return
  }

  conexion = { estado: 'conectando' }
  avisarCambio()
  try {
    const config = loadConfig(getEnvPath())
    const listas = await crearImpresoras(config.impresoras)
    abiertas = listas.impresoras.map((i) => i.printer)
    const nuevo = new PrintAgent(config, listas.impresoras, {
      archivoDeCola: path.join(app.getPath('userData'), 'cola.json'),
      decodificarImagen,
    })
    agent = nuevo

    nuevo.on('status', (e: { status: string; message?: string }) => {
      conexion = { estado: ESTADO_DE_CONEXION[e.status] ?? 'sin_conexion', detalle: e.message }
      avisarCambio()
    })
    nuevo.on('job', () => {
      ultimaActividad = Date.now()
    })
    nuevo.on('cola', avisarCambio)
    nuevo.on('impresora', (e: { id: string; ok: boolean; error?: string }) => {
      const antes = impresoras.find((i) => i.id === e.id)?.estado
      impresoras = impresoras.map((i) =>
        i.id === e.id ? { ...i, estado: e.ok ? 'lista' : 'falla', error: e.ok ? undefined : e.error } : i,
      )
      avisarCambio()
      if (!e.ok && antes !== 'falla') avisarDelFallo(e.id, e.error)
    })
    nuevo.connect()
  } catch (err) {
    if (!hayToken(leerEnv())) {
      conexion = { estado: 'sin_configurar' }
    } else {
      conexion = { estado: 'error', detalle: mensajeDe(err) }
    }
    avisarCambio()
  }
}

function avisarDelFallo(id: string, error?: string): void {
  // Se espera un poco: la cola todavía está decidiendo qué hace con el ticket.
  setTimeout(() => {
    const falla = impresoras.find((i) => i.id === id && i.estado === 'falla')
    if (!falla) return
    const { titulo, queHacer } = explicarFallo(error)
    const n = agent?.enEspera(id) ?? 0
    const espera = n === 0 ? '' : n === 1 ? ' Hay 1 ticket esperando.' : ` Hay ${n} tickets esperando.`
    notificar(impresoras.length > 1 ? `${falla.nombre}: ${titulo}` : titulo, queHacer + espera)
  }, 1_500)
}

function impresorasDe(env: Valores): ImpresoraEnPantalla[] {
  return puestosEnUso(env).map((id) => {
    const valor = (dato: Parameters<typeof claveDeImpresora>[1]) => env[claveDeImpresora(id, dato)] ?? ''
    const tipo = valor('TYPE') || 'network'
    const destino =
      { windows: valor('NAME'), serial: valor('SERIAL_PATH'), file: path.basename(valor('FILE_PATH')) }[tipo] ??
      valor('HOST')
    return {
      id,
      nombre: nombreDeImpresora(id, valor('LABEL')),
      destino,
      tipo,
      papel: valor('PAPER_WIDTH') || '80mm',
      estado: 'desconocido',
    }
  })
}

// ─── IPC ──────────────────────────────────────────────────────────────────────

ipcMain.handle('estado:leer', (): EstadoDeLaApp => estadoActual())

ipcMain.handle('config:leer', () => {
  const { MANDO_AGENT_TOKEN: _codigo, ...valores } = leerEnv()
  return { valores, hayCodigo: hayToken(leerEnv()) }
})

ipcMain.handle('config:guardar', async (_e, valores: Valores): Promise<Respuesta> => {
  try {
    const cambios = { ...valores }
    // Vacío = «no lo cambié»: la ventana nunca recibe el código guardado.
    if (!cambios.MANDO_AGENT_TOKEN?.trim()) delete cambios.MANDO_AGENT_TOKEN
    if (cambios.MANDO_BACKEND_URL !== undefined && !/^https?:\/\/\S+$/.test(cambios.MANDO_BACKEND_URL.trim())) {
      return { ok: false, error: 'La dirección del servidor tiene que empezar con https://' }
    }

    const envPath = getEnvPath()
    if (!fs.existsSync(envPath) && fs.existsSync(getExamplePath())) {
      fs.copyFileSync(getExamplePath(), envPath)
    }
    const contenido = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : ''
    fs.writeFileSync(envPath, conValores(contenido, cambios), 'utf8')
  } catch (err) {
    return { ok: false, error: `No se pudo guardar: ${mensajeDe(err)}` }
  }
  await startAgent()
  return { ok: true }
})

/**
 * La prueba va por el agente que está corriendo, no por una impresora aparte: es
 * el mismo camino de un ticket real, y con una impresora por puerto COM abrirlo
 * dos veces daba siempre «acceso denegado».
 */
ipcMain.handle('impresora:prueba', async (_e, id?: string): Promise<Respuesta> => {
  if (!agent) return { ok: false, error: conexion.detalle ?? 'Falta terminar la configuración' }
  try {
    await agent.imprimirPrueba(id)
    return { ok: true }
  } catch (err) {
    return { ok: false, error: mensajeDe(err) }
  }
})

ipcMain.handle('cola:reintentar', () => agent?.reintentarAhora())
ipcMain.handle('cola:reimprimir', (_e, id: string) => agent?.reimprimir(id) ?? false)
ipcMain.handle('cola:confirmar', (_e, id: string) => agent?.confirmarQueSalio(id) ?? false)
ipcMain.handle('cola:descartar', (_e, id: string) => agent?.descartar(id) ?? false)

/** El modo `windows` exige el nombre exacto: se ofrece la lista en vez de pedirlo a mano. */
ipcMain.handle('impresoras:listar', async (): Promise<string[]> => {
  try {
    return ((await mainWindow?.webContents.getPrintersAsync()) ?? []).map((p) => p.name)
  } catch {
    return []
  }
})

ipcMain.handle('app:abrir-config', () => void shell.openPath(getEnvPath()))
ipcMain.handle('app:inicio-con-windows', (_e, activo: boolean) => ponerInicioConWindows(activo === true))
ipcMain.handle('app:actualizar', () => actualizador?.instalar(false))

// ─── Bandeja del sistema ──────────────────────────────────────────────────────

/** Solo se sale de verdad desde el menú de la bandeja. */
let saliendoDeVerdad = false

/**
 * Los `args` van también al LEER: Windows compara la entrada completa, y sin
 * ellos la casilla salía siempre desmarcada aunque estuviera activo.
 */
const ENTRADA_DE_INICIO = { args: ['--oculto'] }
const iniciaConWindows = (): boolean => app.isPackaged && app.getLoginItemSettings(ENTRADA_DE_INICIO).openAtLogin

function ponerInicioConWindows(activo: boolean): void {
  if (!app.isPackaged) return
  app.setLoginItemSettings({ ...ENTRADA_DE_INICIO, openAtLogin: activo })
  avisarCambio()
}

function iconoBandeja(): Electron.NativeImage {
  const ruta = app.isPackaged
    ? path.join(process.resourcesPath, 'icon.png')
    : path.join(app.getAppPath(), 'build', 'icon.png')
  const img = nativeImage.createFromPath(ruta)
  return img.isEmpty() ? img : img.resize({ width: 16, height: 16 })
}

let menuPintado = ''
function refrescarBandeja(): void {
  if (!tray) return
  const texto = resumenCorto()
  const inicio = iniciaConWindows()
  // Repintar el menú lo cierra si alguien lo tiene abierto: solo si cambió algo.
  if (menuPintado === `${texto}|${inicio}`) return
  menuPintado = `${texto}|${inicio}`

  tray.setToolTip(`Mando Print Agent: ${texto}`)
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: texto.charAt(0).toUpperCase() + texto.slice(1), enabled: false },
      { type: 'separator' },
      { label: 'Abrir', click: () => mostrarVentana() },
      { label: 'Reiniciar agente', click: () => void startAgent() },
      { type: 'separator' },
      {
        label: process.platform === 'darwin' ? 'Abrir al iniciar sesión' : 'Iniciar con Windows',
        type: 'checkbox',
        checked: inicio,
        click: (item) => ponerInicioConWindows(item.checked),
      },
      { type: 'separator' },
      { label: 'Salir (deja de imprimir)', click: () => app.quit() },
    ]),
  )
}

// ─── Arranque y salida ────────────────────────────────────────────────────────

/**
 * ⚠️ Dos copias del agente conectadas con el mismo token imprimirían **cada
 * ticket por duplicado**. El bloqueo de instancia única lo impide y, de paso,
 * hace que abrir el acceso directo otra vez muestre la ventana que ya existe.
 */
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => mostrarVentana())
  // Mac: clic en el Dock con la ventana cerrada.
  app.on('activate', () => mostrarVentana())

  void app.whenReady().then(async () => {
    migrarConfigAntigua()
    tray = new Tray(iconoBandeja())
    tray.on('click', () => mostrarVentana())
    refrescarBandeja()

    // Arrancado por Windows o tras actualizarse solo: trabaja en la bandeja sin
    // robarle la pantalla a nadie. Si falta configurarlo, sí hay que enseñarlo.
    const oculta =
      process.argv.includes('--oculto') ||
      leerMarcas().arrancarOculta === true ||
      // Mac no pasa argumentos al abrir la app con la sesión: lo dice de esta forma.
      (process.platform === 'darwin' && app.getLoginItemSettings().wasOpenedAtLogin)
    if (leerMarcas().arrancarOculta) ponerMarcas({ arrancarOculta: false })
    const faltaConfigurar = app.isPackaged && !hayToken(leerEnv())
    if (!oculta || faltaConfigurar) createWindow()

    actualizador = iniciarActualizador({
      alCambiar: (e) => {
        actualizacion = e
        avisarCambio()
      },
      hayCalma: (ms) => !mainWindow && (agent?.enEspera() ?? 0) === 0 && Date.now() - ultimaActividad > ms,
      prepararReinicio: async (seguirOculta) => {
        ponerMarcas({ arrancarOculta: seguirOculta })
        await pararAgente(10_000)
        yaParado = true
      },
      // eslint-disable-next-line no-console
      log: (mensaje) => console.log(`[actualizador] ${mensaje}`),
    })

    await startAgent()
  })
}

/**
 * ⚠️ NO se cierra la aplicación al cerrar la ventana: el local dejaría de
 * imprimir en cuanto alguien pulsa la X. Se sale desde la bandeja.
 */
app.on('window-all-closed', () => {
  // Deliberadamente vacío.
})

let yaParado = false
app.on('before-quit', (evento) => {
  saliendoDeVerdad = true
  if (yaParado) return
  // Se espera al ticket que está saliendo: si no, quedaría «por confirmar».
  evento.preventDefault()
  void pararAgente(5_000)
    .catch(() => undefined)
    .finally(() => {
      yaParado = true
      app.quit()
    })
})
