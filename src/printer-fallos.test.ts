import { describe, expect, it } from 'vitest'
import * as net from 'net'
import { EventEmitter } from 'events'
import { NetworkPrinter, SerialPrinter, WindowsPrinter } from './printer'
import { HostDePowerShell } from './windows-host'
import { ErrorDeImpresion } from './errores-impresion'

/**
 * De esta clasificación depende que un ticket no se pierda ni salga dos veces:
 * aquí se prueba con sockets y PowerShell de verdad, no con simulacros.
 */
async function falloDe(promesa: Promise<unknown>): Promise<ErrorDeImpresion> {
  try {
    await promesa
  } catch (err) {
    expect(err).toBeInstanceOf(ErrorDeImpresion)
    return err as ErrorDeImpresion
  }
  throw new Error('se esperaba un fallo')
}

async function servidor(alConectar: (s: net.Socket) => void) {
  const abiertos = new Set<net.Socket>()
  const srv = net.createServer((s) => {
    abiertos.add(s)
    s.on('error', () => {})
    alConectar(s)
  })
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r))
  return {
    puerto: (srv.address() as net.AddressInfo).port,
    cerrar: () => {
      abiertos.forEach((s) => s.destroy())
      return new Promise((r) => srv.close(r))
    },
  }
}

describe('impresora de red', () => {
  it('apagada: seguro que no salió', async () => {
    const { puerto, cerrar } = await servidor(() => {})
    await cerrar()
    const impresora = new NetworkPrinter('127.0.0.1', puerto)
    expect((await falloDe(impresora.print(new Uint8Array([1])))).noSalio).toBe(true)
    expect((await falloDe(impresora.comprobar())).noSalio).toBe(true)
  })

  it('comprobar no manda nada que se imprima: solo pregunta el estado', async () => {
    let recibidos = ''
    const { puerto, cerrar } = await servidor((s) => s.on('data', (d) => (recibidos += d.toString('hex'))))
    await new NetworkPrinter('127.0.0.1', puerto).comprobar()
    await new Promise((r) => setTimeout(r, 30))
    await cerrar()
    expect(recibidos).toBe('100401100402100404')
  })
})

describe('impresora por puerto COM', () => {
  class PuertoFalso extends EventEmitter {
    static conectado = true
    static escrito: number[] = []
    static falloAlEscribir: Error | null = null
    isOpen = false
    open(cb: (e: Error | null) => void) {
      if (!PuertoFalso.conectado) return cb(new Error('File not found'))
      this.isOpen = true
      cb(null)
    }
    write(b: Buffer, cb: (e?: Error | null) => void) {
      if (PuertoFalso.falloAlEscribir) return cb(PuertoFalso.falloAlEscribir)
      PuertoFalso.escrito.push(...b)
      cb()
    }
    drain(cb: (e?: Error | null) => void) {
      cb()
    }
    close() {
      this.isOpen = false
    }
  }

  it('sin cable no imprime y se puede reintentar; al volver el cable imprime sin reiniciar', async () => {
    const impresora = new SerialPrinter('COM3', 9600, () => PuertoFalso)
    PuertoFalso.conectado = false
    const fallo = await falloDe(impresora.print(new Uint8Array([7])))
    expect(fallo.noSalio).toBe(true)
    expect(fallo.message).toContain('COM3')

    PuertoFalso.conectado = true
    await impresora.print(new Uint8Array([7]))
    expect(PuertoFalso.escrito).toEqual([7])
  })

  it('si falla escribiendo, quizá salió', async () => {
    PuertoFalso.conectado = true
    PuertoFalso.falloAlEscribir = new Error('Writing to COM port')
    const fallo = await falloDe(new SerialPrinter('COM3', 9600, () => PuertoFalso).print(new Uint8Array([7])))
    PuertoFalso.falloAlEscribir = null
    expect(fallo.noSalio).toBe(false)
  })
})

describe.skipIf(process.platform !== 'win32')('impresora de Windows (PowerShell real)', () => {
  const INEXISTENTE = 'Mando-Impresora-Que-No-Existe'

  it('un nombre que no existe: seguro que no salió, por los dos caminos', async () => {
    const conResidente = new WindowsPrinter(INEXISTENTE)
    try {
      expect((await falloDe(conResidente.comprobar())).noSalio).toBe(true)
      expect((await falloDe(conResidente.print(new Uint8Array([1])))).noSalio).toBe(true)
    } finally {
      conResidente.close()
    }
    const sinResidente = new WindowsPrinter(INEXISTENTE, 20_000, { residente: false })
    const fallo = await falloDe(sinResidente.print(new Uint8Array([1])))
    expect(fallo.noSalio).toBe(true)
    expect(fallo.message).toContain('1801')
  }, 60_000)

  it('sin PowerShell no se mandó nada', async () => {
    const host = new HostDePowerShell({
      spawn: (() => {
        throw new Error('no existe')
      }) as never,
    })
    // El camino de respaldo también falla: el nombre no existe.
    const fallo = await falloDe(new WindowsPrinter(INEXISTENTE, 20_000, { host }).print(new Uint8Array([1])))
    expect(fallo.noSalio).toBe(true)
  }, 60_000)
})
