import { describe, expect, it } from 'vitest'
import { MacPrinter, type Correr } from './impresora-de-mac'

const TIEMPOS = { sondeoMs: 1, conectarMs: 15, terminarMs: 60 }
const TICKET = new Uint8Array([0x1b, 0x40, 0xff, 0x00])

/** El sistema de impresión de macOS, con las respuestas copiadas de uno real. */
function mac(o: { existe?: boolean; estado?: number; motivos?: string; terminaEn?: number; cancela?: boolean; alerta?: string; llegaTarde?: boolean } = {}) {
  const { existe = true, estado = 3, motivos = 'none', terminaEn = Infinity, cancela = true } = o
  const { alerta = 'job-completed-successfully', llegaTarde = false } = o
  let fin = alerta
  const llamadas: string[][] = []
  const recibido: Uint8Array[] = []
  let miradas = 0
  let pendiente = false
  const correr: Correr = async (comando, args, entrada) => {
    const nombre = comando.split('/').pop()!
    llamadas.push([nombre, ...args])
    if (nombre === 'lpoptions') {
      return {
        codigo: 0,
        texto: existe ? `copies=1 printer-info='Mi Ticketera' printer-state=${estado} printer-state-reasons=${motivos} printer-type=1` : '',
      }
    }
    if (nombre === 'lp') {
      recibido.push(entrada!)
      pendiente = true
      return { codigo: 0, texto: 'request id is Mi_Ticketera-18 (0 file(s))' }
    }
    if (nombre === 'cancel') {
      if (cancela) pendiente = false
      if (alerta === 'job-completed-successfully' && !llegaTarde) fin = 'job-canceled-by-user'
      return { codigo: 0, texto: '' }
    }
    if (args.includes('completed')) {
      const de = (id: number, a: string) =>
        `Mi_Ticketera-${id}         caja    1024   Fri Dec 25 03:39:09 2026\n\tStatus: \n\tAlerts: ${a}\n\tqueued for Mi_Ticketera\n`
      return { codigo: 0, texto: de(18, fin) + de(17, 'job-canceled-by-user') }
    }
    if (++miradas > terminaEn) pendiente = false
    return { codigo: 0, texto: pendiente ? 'Mi_Ticketera-18 caja 1024 Fri Dec 25 03:39:00 2026' : '' }
  }
  return { impresora: new MacPrinter('Mi_Ticketera', TIEMPOS, correr), llamadas, recibido }
}
const cancelados = (l: string[][]) => l.filter(([c]) => c === 'cancel').map(([, id]) => id)

describe('impresora agregada en un Mac', () => {
  it.each(['job-completed-successfully', 'processing-to-stop-point'])('manda los bytes tal cual y espera a que salgan (%s)', async (alerta) => {
    const { impresora, llamadas, recibido } = mac({ terminaEn: 3, alerta })
    await impresora.print(TICKET)
    expect(recibido).toEqual([TICKET])
    expect(llamadas.find(([c]) => c === 'lp')).toEqual(['lp', '-d', 'Mi_Ticketera', '-o', 'raw', '-t', 'Mando'])
    expect(cancelados(llamadas)).toEqual([])
  })

  it('apagada: lo retira de macOS y lo deja para reintentar', async () => {
    const { impresora, llamadas } = mac({ estado: 4, motivos: 'offline-report,connecting-to-device' })
    await expect(impresora.print(TICKET)).rejects.toMatchObject({
      noSalio: true,
      message: expect.stringContaining('apagada o desconectada'),
    })
    expect(cancelados(llamadas)).toEqual(['Mi_Ticketera-18'])
  })

  it('que haya estado apagada antes no impide imprimir', async () => {
    const { impresora } = mac({ motivos: 'offline-report', terminaEn: 2 })
    await expect(impresora.print(TICKET)).resolves.toBeUndefined()
  })

  it('se traba a mitad: quizá salió, no se reintenta solo', async () => {
    const { impresora, llamadas } = mac({ estado: 4 })
    await expect(impresora.print(TICKET)).rejects.toMatchObject({ noSalio: false })
    expect(cancelados(llamadas)).toEqual(['Mi_Ticketera-18'])
  })

  it.each(['job-canceled-by-user', 'aborted-by-system'])(
    'desaparece de la cola sin imprimirse (%s): no se da por impreso',
    async (alerta) => {
      const { impresora } = mac({ terminaEn: 2, alerta })
      await expect(impresora.print(TICKET)).rejects.toMatchObject({ noSalio: false })
    },
  )

  it('la encienden justo al retirarlo y ya salió: no se reintenta', async () => {
    const { impresora, llamadas } = mac({ estado: 4, motivos: 'connecting-to-device', llegaTarde: true })
    await expect(impresora.print(TICKET)).resolves.toBeUndefined()
    expect(cancelados(llamadas)).toEqual(['Mi_Ticketera-18'])
  })

  it('si macOS no suelta el ticket, no se reintenta: saldría dos veces', async () => {
    const { impresora } = mac({ estado: 4, motivos: 'connecting-to-device', cancela: false })
    await expect(impresora.print(TICKET)).rejects.toMatchObject({ noSalio: false })
  })

  it.each([
    ['no existe', { existe: false }, 'no coincide con ninguna impresora'],
    ['está en pausa', { estado: 5 }, 'en pausa'],
  ])('%s: lo dice sin mandar nada', async (_caso, opciones, texto) => {
    const { impresora, recibido } = mac(opciones)
    await expect(impresora.comprobar()).rejects.toThrow(texto)
    await expect(impresora.print(TICKET)).rejects.toMatchObject({ noSalio: true })
    expect(recibido).toEqual([])
  })

  it.skipIf(process.platform !== 'darwin')('en un Mac real, una que no existe', async () => {
    await expect(new MacPrinter('Mando_No_Existe').comprobar()).rejects.toThrow('no coincide con ninguna')
  })
})
