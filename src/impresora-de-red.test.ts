import { afterEach, describe, expect, it } from 'vitest'
import * as net from 'net'
import { ColaDeImpresion } from './cola'
import { ErrorDeImpresion } from './errores-impresion'
import { NetworkPrinter } from './impresora-de-red'

/**
 * Con sockets de verdad contra una ticketera falsa que contesta byte a byte lo
 * mismo que una térmica real de 80 mm (medido el 2026-12-25).
 */
const TIEMPOS = { estadoMs: 60, sondeoMs: 20, confirmarMs: 250 }
const cerrar: Array<() => Promise<unknown>> = []
afterEach(async () => {
  await Promise.all(cerrar.splice(0).map((c) => c()))
})

interface Falsa {
  contestaEstado: boolean
  confirma: boolean
  papel: boolean
  tapa: boolean
  /** Lo que pasa al recibir el ticket, antes de confirmar. */
  alImprimir?: (s: net.Socket) => void | 'callar'
  tickets: string[]
  consultas: number
  puerto: number
}

async function ticketera(extra: Partial<Falsa> = {}): Promise<Falsa> {
  const f: Falsa = { contestaEstado: true, confirma: true, papel: true, tapa: false, tickets: [], consultas: 0, puerto: 0, ...extra }
  const abiertos = new Set<net.Socket>()
  const srv = net.createServer((s) => {
    abiertos.add(s)
    s.on('error', () => {})
    let muda = false
    s.on('data', (d) => {
      let texto = ''
      const responder: number[] = []
      for (let i = 0; i < d.length; i++) {
        if (d[i] === 0x10 && d[i + 1] === 0x04) {
          const n = d[i + 2]
          f.consultas += 1
          const lista = f.papel && !f.tapa
          if (n === 1) responder.push(lista ? 0x16 : 0x1e)
          if (n === 2) responder.push(0x12 | (f.tapa ? 0x04 : 0) | (f.papel ? 0 : 0x20))
          if (n === 4) responder.push(f.papel ? 0x12 : 0x72)
          i += 2
        } else if (d[i] === 0x1d && d[i + 1] === 0x72) {
          if (f.confirma && f.papel) responder.push(0x00)
          i += 2
        } else texto += String.fromCharCode(d[i]!)
      }
      if (texto) {
        f.tickets.push(texto)
        if (f.alImprimir?.(s) === 'callar') muda = true
      }
      if (f.contestaEstado && !muda && responder.length && !s.destroyed) s.write(Buffer.from(responder))
    })
  })
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r))
  cerrar.push(() => {
    abiertos.forEach((s) => s.destroy())
    return new Promise((r) => srv.close(r))
  })
  f.puerto = (srv.address() as net.AddressInfo).port
  return f
}

const impresora = (f: Falsa) => new NetworkPrinter('127.0.0.1', f.puerto, 500, TIEMPOS)
const T = new Uint8Array(Buffer.from('TICKET'))
async function falloDe(p: Promise<unknown>): Promise<ErrorDeImpresion> {
  const err = await p.then(() => null, (e: unknown) => e)
  expect(err).toBeInstanceOf(ErrorDeImpresion)
  return err as ErrorDeImpresion
}

describe('ticketera de red que contesta', () => {
  it('imprime y lo da por hecho cuando ella dice que terminó', async () => {
    const f = await ticketera()
    await impresora(f).print(T)
    expect(f.tickets).toEqual(['TICKET'])
  })

  it.each([
    ['sin papel', { papel: false }, /sin papel/],
    ['con la tapa abierta', { tapa: true }, /tapa abierta/],
    ['abierta y sin papel, manda la tapa', { tapa: true, papel: false }, /tapa abierta/],
  ])('%s no le manda el ticket: seguro que no salió', async (_caso, estado, mensaje) => {
    const f = await ticketera(estado)
    const fallo = await falloDe(impresora(f).print(T))
    expect(fallo.noSalio).toBe(true)
    expect(fallo.message).toMatch(mensaje)
    expect(f.tickets).toEqual([])
    expect((await falloDe(impresora(f).comprobar())).message).toMatch(mensaje)
  })

  it('si el papel se acaba a mitad, quizá salió: no se reintenta solo', async () => {
    const f = await ticketera()
    f.alImprimir = () => void (f.papel = false)
    const fallo = await falloDe(impresora(f).print(T))
    expect(fallo.noSalio).toBe(false)
    expect(fallo.message).toContain('sin papel a mitad del ticket')
  })

  it.each([
    ['se apaga mientras imprime', () => 'callar' as const],
    ['corta la conexión con un error', (s: net.Socket) => void s.resetAndDestroy()],
  ])('si %s, quizá salió', async (_caso, alImprimir) => {
    const f = await ticketera({ alImprimir })
    expect((await falloDe(impresora(f).print(T))).noSalio).toBe(false)
  })

  it('si no confirma pero está encendida y con papel, vale; y no se le vuelve a esperar', async () => {
    const f = await ticketera({ confirma: false })
    const p = impresora(f)
    await p.print(T)
    const inicio = Date.now()
    await p.print(T)
    expect(Date.now() - inicio).toBeLessThan(TIEMPOS.confirmarMs)
    expect(f.tickets).toHaveLength(2)
  })

  it('al poner papel salen los que esperaban, una vez y en orden', async () => {
    const f = await ticketera({ papel: false })
    const p = impresora(f)
    const cola = new ColaDeImpresion({ imprimir: (b) => p.print(b), esperasMs: [20] })
    cola.agregar({ id: 'a', tipo: 'KITCHEN' }, new Uint8Array(Buffer.from('A')))
    cola.agregar({ id: 'b', tipo: 'KITCHEN' }, new Uint8Array(Buffer.from('B')))
    await expect.poll(() => f.consultas).toBeGreaterThan(6)
    expect(f.tickets).toEqual([])
    expect(cola.enEspera).toBe(2)
    f.papel = true
    await expect.poll(() => cola.enEspera).toBe(0)
    expect(f.tickets).toEqual(['A', 'B'])
    await cola.detener(500)
  })
})

describe('ticketera de red que no contesta', () => {
  it('a una lenta le llega entero un ticket con un logo grande', async () => {
    let bytes = 0
    const srv = net.createServer({ highWaterMark: 1024 }, (s) => {
      s.on('error', () => {})
      s.on('data', (d) => {
        bytes += d.length
        s.pause()
        setTimeout(() => s.resume(), 1)
      })
    })
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r))
    cerrar.push(() => new Promise((r) => srv.close(r)))
    const grande = new Uint8Array(1_500_000).fill(0x41)
    await new NetworkPrinter('127.0.0.1', (srv.address() as net.AddressInfo).port, 500, TIEMPOS).print(grande)
    await expect.poll(() => bytes, { timeout: 8_000 }).toBeGreaterThanOrEqual(grande.length)
  }, 10_000)

  it('imprime igual, y a la segunda deja de preguntarle', async () => {
    const f = await ticketera({ contestaEstado: false })
    const p = impresora(f)
    await p.print(T)
    await p.print(T)
    const consultas = f.consultas
    await p.print(T)
    // No se la espera: el papel llega un instante después de darlo por mandado.
    await expect.poll(() => f.tickets).toHaveLength(3)
    expect(f.consultas).toBe(consultas)
  })

  it('una que cuelga al preguntarle no deja al local sin imprimir', async () => {
    let salio = ''
    const srv = net.createServer((s) => {
      s.on('error', () => {})
      s.on('data', (d) => (d[0] === 0x10 ? s.destroy() : (salio += d.toString('latin1'))))
    })
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r))
    cerrar.push(() => new Promise((r) => srv.close(r)))
    const p = new NetworkPrinter('127.0.0.1', (srv.address() as net.AddressInfo).port, 500, TIEMPOS)
    expect((await falloDe(p.print(T))).noSalio).toBe(true)
    expect((await falloDe(p.print(T))).noSalio).toBe(true)
    await p.print(T)
    await expect.poll(() => salio).toBe('TICKET')
  })
})
