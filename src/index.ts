import * as path from 'path'
import { loadConfig } from './config'
import { crearImpresoras } from './printer'
import { PrintAgent, VERSION_AGENTE } from './agent'

const BANNER = `
╔══════════════════════════════════════════╗
║            Mando Print Agent             ║
║  Agente local de impresión térmica ESC/POS ║
╚══════════════════════════════════════════╝
`

async function main(): Promise<void> {
  console.log(BANNER)
  console.log(`[INFO ] Versión    : ${VERSION_AGENTE}`)

  // ─── Cargar configuración ────────────────────────────────────────────────
  let config: ReturnType<typeof loadConfig>
  try {
    config = loadConfig()
  } catch (err) {
    console.error(
      '[ERROR] Configuración inválida:',
      err instanceof Error ? err.message : err,
    )
    process.exit(1)
  }

  console.log(`[INFO ] Backend    : ${config.backendUrl}`)
  for (const i of config.impresoras) {
    const destino = {
      network: `${i.printerHost}:${i.printerPort}`,
      serial: `${i.serialPath} @ ${i.serialBaudRate} baud`,
      windows: i.printerName,
      file: i.filePath,
    }[i.printerType]
    console.log(`[INFO ] Impresora  : ${i.nombre} — ${i.printerType} ${destino} (${i.paperWidth})`)
  }
  console.log(`[INFO ] Heartbeat  : cada ${config.heartbeatIntervalMs / 1000}s`)
  console.log('')

  // ─── Inicializar impresora ────────────────────────────────────────────────
  let impresoras: Awaited<ReturnType<typeof crearImpresoras>>['impresoras']
  try {
    const listas = await crearImpresoras(config.impresoras)
    impresoras = listas.impresoras
    for (const problema of listas.problemas) console.error(`[ERROR] ${problema}`)
    console.log(`[INFO ] Impresoras listas: ${impresoras.length - listas.problemas.length} de ${impresoras.length}.`)
  } catch (err) {
    console.error(
      '[ERROR] No se pudo inicializar la impresora:',
      err instanceof Error ? err.message : err,
    )
    process.exit(1)
  }

  // ─── Conectar al backend ──────────────────────────────────────────────────
  const agent = new PrintAgent(config, impresoras, {
    archivoDeCola: path.join(process.cwd(), '.cola-impresion.json'),
  })
  agent.connect()

  // ─── Apagado gracioso ─────────────────────────────────────────────────────
  const shutdown = (signal: string) => {
    console.log(`\n[INFO ] Señal ${signal} recibida — apagando...`)
    void agent.detener(5_000).finally(() => {
      for (const { printer } of impresoras) printer.close?.()
      process.exit(0)
    })
  }

  process.on('SIGINT', () => shutdown('SIGINT'))
  process.on('SIGTERM', () => shutdown('SIGTERM'))

  // Mantener el proceso vivo (el socket.io-client no lo hace por sí solo en todos los entornos)
  // El setInterval actúa como "keep-alive" trivial; el timer de heartbeat es el real.
  setInterval(() => {
    // no-op keep-alive
  }, 60_000)
}

main()
