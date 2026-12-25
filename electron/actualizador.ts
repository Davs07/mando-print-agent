import { app } from 'electron'
import { autoUpdater } from 'electron-updater'
import type { EstadoDeActualizacion } from './ipc-types'

/**
 * Actualización automática desde GitHub Releases.
 *
 * Los releases ya publicaban `latest.yml`, pero nadie lo leía: cada local tenía
 * que bajar el instalador nuevo a mano, así que un arreglo no llegaba.
 *
 * CUÁNDO SE INSTALA: reiniciar tarda unos segundos, y un ticket enviado en ese
 * rato se pierde. Por eso solo se instala sola con una hora sin tickets y la
 * ventana cerrada, o al salir de la app. Mientras tanto la ventana ofrece el
 * botón para hacerlo cuando convenga.
 */
const CADA_CUANTO_SE_BUSCA_MS = 6 * 60 * 60 * 1000
const CADA_CUANTO_SE_INTENTA_MS = 5 * 60 * 1000
const CALMA_NECESARIA_MS = 60 * 60 * 1000

export interface OpcionesDelActualizador {
  alCambiar: (e: EstadoDeActualizacion) => void
  /** ¿Se puede reiniciar sin molestar? Recibe cuánto tiempo sin tickets hace falta. */
  hayCalma: (ms: number) => boolean
  /** Deja la app lista para cerrarse. `oculta`: que al volver no abra la ventana. */
  prepararReinicio: (oculta: boolean) => Promise<void>
  log: (mensaje: string) => void
}

export interface Actualizador {
  instalar: (oculta: boolean) => Promise<void>
}

export function iniciarActualizador(o: OpcionesDelActualizador): Actualizador {
  let lista = false
  let instalando = false

  const instalar = async (oculta: boolean) => {
    if (!lista || instalando) return
    instalando = true
    await o.prepararReinicio(oculta)
    // Silenciosa y volviendo a abrir: nadie tiene que tocar el instalador.
    autoUpdater.quitAndInstall(true, true)
  }

  // Sin empaquetar no hay instalación que actualizar. Y macOS solo deja actualizarse a
  // las apps firmadas con un certificado de Apple, que esta todavía no tiene.
  if (!app.isPackaged || process.platform === 'darwin') return { instalar }

  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.logger = null

  let version = ''
  autoUpdater.on('update-available', (info) => {
    version = info.version
    o.log(`Hay una versión nueva: ${version}`)
    o.alCambiar({ estado: 'descargando', version, porcentaje: 0 })
  })
  let ultimo = -1
  autoUpdater.on('download-progress', (p) => {
    const porcentaje = Math.floor(p.percent)
    if (porcentaje === ultimo) return
    ultimo = porcentaje
    o.alCambiar({ estado: 'descargando', version, porcentaje })
  })
  autoUpdater.on('update-downloaded', (info) => {
    lista = true
    o.log(`Versión ${info.version} lista para instalar`)
    o.alCambiar({ estado: 'lista', version: info.version })
  })
  autoUpdater.on('error', (err) => {
    // Sin internet o con GitHub caído no se molesta a nadie: se vuelve a probar.
    o.log(`No se pudo actualizar: ${err.message}`)
    if (!lista) o.alCambiar({ estado: 'ninguna' })
  })

  const buscar = () => {
    if (!lista) void autoUpdater.checkForUpdates().catch(() => undefined)
  }
  buscar()
  setInterval(buscar, CADA_CUANTO_SE_BUSCA_MS)
  setInterval(() => {
    if (lista && o.hayCalma(CALMA_NECESARIA_MS)) void instalar(true)
  }, CADA_CUANTO_SE_INTENTA_MS)

  return { instalar }
}
