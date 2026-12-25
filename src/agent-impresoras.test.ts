import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { io } from 'socket.io-client'
import { PrintAgent, type ImpresoraDelAgente } from './agent'
import type { PrintAgentConfig } from './config'
import { ErrorDeImpresion } from './errores-impresion'
import { formatoConPlantilla, parseEscPos, plantillaPorDefecto } from './vendor/printing'

/** Varias ticketeras en un equipo, y el logo en el papel del cliente. */

const emitidos: Array<{ event: string; data: any }> = []
const manejadores: Record<string, Array<(...args: any[]) => void>> = {}

vi.mock('socket.io-client', () => ({
  io: vi.fn(() => ({
    id: 'socket-test',
    connected: true,
    on: (event: string, handler: (...args: any[]) => void) => {
      ;(manejadores[event] ??= []).push(handler)
    },
    emit: (event: string, data: unknown) => {
      emitidos.push({ event, data })
    },
    disconnect: vi.fn(),
  })),
}))

const config: PrintAgentConfig = {
  token: 'mpag_test',
  backendUrl: 'http://localhost:3001',
  printerType: 'file',
  printerPort: 9100,
  serialBaudRate: 9600,
  heartbeatIntervalMs: 25_000,
  paperWidth: '80mm',
  logLevel: 'error',
  impresoras: [],
}

/** Una impresora que guarda lo que recibe; con `lenta`, espera a que la suelten. */
function impresora(id: string, nombre: string, paperWidth: '58mm' | '80mm' = '80mm', lenta = false) {
  const papeles: Uint8Array[] = []
  let soltar = () => undefined as void
  const espera = lenta ? new Promise<void>((r) => (soltar = r)) : Promise.resolve()
  return {
    id,
    nombre,
    paperWidth,
    papeles,
    soltar: () => soltar(),
    printer: {
      print: async (bytes: Uint8Array) => {
        await espera
        papeles.push(bytes)
      },
    },
  } satisfies ImpresoraDelAgente & Record<string, unknown>
}

const trabajo = (extra: Record<string, unknown> = {}) => ({
  jobId: 'j1',
  businessId: 'b1',
  agentId: 'a1',
  orderId: 'o1',
  ticketType: 'KITCHEN',
  paperWidth: '80mm',
  timestamp: '2026-12-24T21:38:00.000Z',
  order: {
    id: 'o1',
    code: '0042',
    createdAt: '2026-12-24T21:38:00.000Z',
    serviceType: 'PARA_LLEVAR',
    total: 20,
    items: [{ quantity: 1, menuItem: { name: 'Capuchino' }, unitPrice: 20, subtotal: 20 }],
  },
  branding: { businessName: 'CAFE ROMA', receiptFormatConfig: '', businessLogoUrl: '' },
  ...extra,
})

const agentes: PrintAgent[] = []
const conectar = (impresoras: ImpresoraDelAgente[], opciones = {}) => {
  const agente = new PrintAgent(config, impresoras, opciones)
  agentes.push(agente)
  agente.connect()
  return agente
}
afterEach(async () => {
  await Promise.all(agentes.splice(0).map((a) => a.detener(50)))
})
const mandar = (payload: unknown) => manejadores['print:job']!.forEach((m) => m(payload))
const resultados = () => emitidos.filter((e) => e.event === 'print:result').map((e) => e.data)
const esperarResultados = (n: number) => vi.waitFor(() => expect(resultados()).toHaveLength(n))
const texto = (b: Uint8Array) => Buffer.from(b).toString('latin1')

beforeEach(() => {
  emitidos.length = 0
  for (const k of Object.keys(manejadores)) delete manejadores[k]
})

describe('varias ticketeras', () => {
  it('al conectarse dice cuáles tiene, para que el panel las enseñe', () => {
    conectar([impresora('1', 'Cocina'), impresora('2', 'Barra', '58mm')])
    const opciones = vi.mocked(io).mock.lastCall![1] as { auth: Record<string, unknown> }
    expect(opciones.auth.impresoras).toEqual([
      { id: '1', nombre: 'Cocina', papel: '80mm' },
      { id: '2', nombre: 'Barra', papel: '58mm' },
    ])
  })

  it('cada trabajo sale en la impresora que pide, y el resultado dice cuál fue', async () => {
    const cocina = impresora('1', 'Cocina')
    const barra = impresora('2', 'Barra')
    conectar([cocina, barra])
    mandar(trabajo({ jobId: 'platos', printerId: '1' }))
    mandar(trabajo({ jobId: 'bebidas', printerId: '2' }))
    await esperarResultados(2)
    expect(cocina.papeles).toHaveLength(1)
    expect(barra.papeles).toHaveLength(1)
    expect(resultados().find((r) => r.jobId === 'bebidas')).toMatchObject({ success: true, printerName: 'Barra' })
  })

  it('sin impresora pedida, o con una que ya no está, sale por la principal', async () => {
    const cocina = impresora('1', 'Cocina')
    const barra = impresora('2', 'Barra')
    conectar([cocina, barra])
    mandar(trabajo())
    mandar(trabajo({ jobId: 'j2', printerId: '4' }))
    await esperarResultados(2)
    expect(cocina.papeles).toHaveLength(2)
    expect(barra.papeles).toHaveLength(0)
  })

  it('una impresora atascada no frena a la otra', async () => {
    const cocina = impresora('1', 'Cocina', '80mm', true)
    const barra = impresora('2', 'Barra')
    conectar([cocina, barra])
    mandar(trabajo({ jobId: 'platos', printerId: '1' }))
    mandar(trabajo({ jobId: 'bebidas', printerId: '2' }))
    await esperarResultados(1)
    expect(resultados()[0]).toMatchObject({ jobId: 'bebidas', success: true })
    cocina.soltar()
    await esperarResultados(2)
  })

  it('con varias, cada una usa su propio papel; con una sola, el que pide el panel', async () => {
    // El nombre va centrado: su margen dice para qué ancho se dibujó.
    const margen = (b: Uint8Array) => parseEscPos(b)[0]!.sangria
    const barra = impresora('2', 'Barra', '58mm')
    conectar([impresora('1', 'Cocina'), barra])
    mandar(trabajo({ printerId: '2', paperWidth: '80mm' }))
    await esperarResultados(1)
    expect(margen(barra.papeles[0]!)).toBeLessThan(10)

    for (const k of Object.keys(manejadores)) delete manejadores[k]
    const unica = impresora('1', 'Principal', '58mm')
    conectar([unica])
    mandar(trabajo({ paperWidth: '80mm' }))
    await esperarResultados(2)
    expect(margen(unica.papeles[0]!)).toBeGreaterThan(12)
  })
})

describe('varias ticketeras, con la cola en disco', () => {
  let carpeta: string
  let archivoDeCola: string
  beforeEach(() => {
    carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'mando-impresoras-'))
    archivoDeCola = path.join(carpeta, 'cola.json')
  })
  afterEach(() => fs.rmSync(carpeta, { recursive: true, force: true }))

  /** Rechaza la conexión hasta que la encienden. */
  function apagada(id: string, nombre: string) {
    const papeles: Uint8Array[] = []
    const estado = { encendida: false }
    const comprobar = async () => {
      if (!estado.encendida) throw new ErrorDeImpresion('ECONNREFUSED', true)
    }
    const print = async (b: Uint8Array) => {
      await comprobar()
      papeles.push(b)
    }
    return { id, nombre, paperWidth: '80mm' as const, papeles, estado, printer: { print, comprobar } }
  }
  /** Lo que hace la app al reiniciarse: soltar del todo y abrir otro agente. */
  async function reiniciar(agente: PrintAgent, impresoras: ImpresoraDelAgente[]) {
    await agente.detener(50)
    for (const k of Object.keys(manejadores)) delete manejadores[k]
    return conectar(impresoras, { archivoDeCola })
  }

  it('la que está apagada guarda lo suyo y no pide nada a la otra; al volver, sale una vez', async () => {
    const caja = impresora('1', 'Caja')
    const barra = apagada('2', 'Barra')
    const agente = conectar([caja, barra], { archivoDeCola })
    const estados: unknown[] = []
    agente.on('impresora', (e) => estados.push(e))
    mandar(trabajo({ jobId: 'platos', printerId: '1' }))
    mandar(trabajo({ jobId: 'bebidas', printerId: '2' }))
    await esperarResultados(1)
    await vi.waitFor(() => expect(estados).toContainEqual({ id: '2', ok: false, error: 'ECONNREFUSED' }))
    expect(resultados()[0]).toMatchObject({ jobId: 'platos', success: true, printerId: '1' })
    expect([agente.enEspera('1'), agente.enEspera('2')]).toEqual([0, 1])
    expect(agente.tickets().map((t) => [t.id, t.impresoraId, t.estado]).sort()).toEqual([
      ['bebidas', '2', 'en_espera'],
      ['platos', '1', 'impreso'],
    ])

    barra.estado.encendida = true
    await reiniciar(agente, [caja, barra])
    await esperarResultados(2)
    expect(resultados()[1]).toMatchObject({ jobId: 'bebidas', success: true, printerName: 'Barra' })
    expect([caja.papeles.length, barra.papeles.length]).toEqual([1, 1])
  })

  it('si se quita una impresora, lo que esperaba en ella sale por la principal', async () => {
    const caja = impresora('1', 'Caja')
    const agente = conectar([caja, apagada('2', 'Barra')], { archivoDeCola })
    mandar(trabajo({ jobId: 'bebidas', printerId: '2' }))
    await vi.waitFor(() => expect(agente.enEspera('2')).toBe(1))

    const nuevo = await reiniciar(agente, [caja])
    await vi.waitFor(() => expect(caja.papeles).toHaveLength(1))
    expect(nuevo.tickets()).toMatchObject([{ id: 'bebidas', impresoraId: '1', estado: 'impreso' }])
    expect(fs.readdirSync(carpeta)).toEqual(['cola.json'])
  })

  it('reiniciar mientras un recibo espera su logo no lo pierde', async () => {
    let llega = (_: Response) => undefined as void
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((r) => (llega = r))))
    const plantilla = plantillaPorDefecto('comprobante')
    for (const bloque of plantilla.blocks) if (bloque.type === 'logo') bloque.visible = true
    const caja = impresora('1', 'Caja')
    const agente = conectar([caja], { archivoDeCola, decodificarImagen: () => null })
    const recibo = trabajo({
      ticketType: 'RECEIPT',
      branding: {
        receiptFormatConfig: JSON.stringify(formatoConPlantilla({}, 'comprobante', plantilla)),
        businessLogoUrl: 'https://res.cloudinary.com/demo/image/upload/v1/logo.png',
      },
    })
    mandar(recibo)
    mandar(recibo)
    const parado = agente.detener(50)
    llega(new Response(new Uint8Array([1])))
    await parado
    vi.unstubAllGlobals()
    expect(caja.papeles).toHaveLength(0)

    await reiniciar(agente, [caja])
    await vi.waitFor(() => expect(caja.papeles).toHaveLength(1))
    await new Promise((r) => setTimeout(r, 30))
    expect(caja.papeles).toHaveLength(1)
  })

  it('un ticket que falla de forma inesperada al entrar no deja fuera a los siguientes', async () => {
    const caja = impresora('1', 'Caja')
    const agente = conectar([caja])
    agente.once('cola', () => {
      throw new Error('inesperado')
    })
    const silencio = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    mandar(trabajo({ jobId: 'a' }))
    mandar(trabajo({ jobId: 'b' }))
    await vi.waitFor(() => expect(resultados().map((r) => r.jobId)).toContain('b'))
    silencio.mockRestore()
  })

  it('reimprimir, confirmar y descartar llegan a la impresora del ticket', async () => {
    const caja = impresora('1', 'Caja')
    const barra = impresora('2', 'Barra')
    const agente = conectar([caja, barra], { archivoDeCola })
    mandar(trabajo({ jobId: 'bebidas', printerId: '2' }))
    await esperarResultados(1)
    expect(agente.reimprimir('bebidas')).toBe(true)
    await vi.waitFor(() => expect(barra.papeles).toHaveLength(2))
    expect(texto(barra.papeles[1]!)).toContain('** REIMPRESION **')
    expect(caja.papeles).toHaveLength(0)
    expect(agente.descartar('no-existe')).toBe(false)
  })

  it('la prueba sale en una o en todas, y el papel dice en cuál', async () => {
    const caja = impresora('1', 'Caja')
    const barra = impresora('2', 'Barra')
    const agente = conectar([caja, barra])
    await agente.imprimirPrueba('2')
    expect([caja.papeles.length, barra.papeles.length]).toEqual([0, 1])
    expect(texto(barra.papeles[0]!)).toContain('Impresora: Barra')
    await agente.imprimirPrueba()
    expect(texto(caja.papeles[0]!)).toContain('Impresora: Caja')
    await expect(agente.imprimirPrueba('4')).rejects.toThrow('ya no está')
  })
})

describe('el logo', () => {
  const conLogo = () => {
    const plantilla = plantillaPorDefecto('comprobante')
    for (const bloque of plantilla.blocks) if (bloque.type === 'logo') bloque.visible = true
    return JSON.stringify(formatoConPlantilla({}, 'comprobante', plantilla))
  }
  const recibo = (extra: Record<string, unknown> = {}) =>
    trabajo({
      ticketType: 'RECEIPT',
      branding: {
        businessName: 'CAFE ROMA',
        receiptFormatConfig: conLogo(),
        businessLogoUrl: 'https://res.cloudinary.com/demo/image/upload/v1/logo.png',
      },
      ...extra,
    })
  /** Un cuadrado negro sobre transparente. */
  const decodificarImagen = () => {
    const lado = 40
    const rgba = new Uint8Array(lado * lado * 4)
    for (let y = 8; y < 32; y++) for (let x = 8; x < 32; x++) rgba[(y * lado + x) * 4 + 3] = 255
    return { rgba, ancho: lado, alto: lado }
  }
  const RASTER = '\x1dv0'

  afterEach(() => vi.unstubAllGlobals())

  it('sale en el recibo si el diseño lo lleva, y se baja una sola vez', async () => {
    const fetch = vi.fn(async () => new Response(new Uint8Array([1])))
    vi.stubGlobal('fetch', fetch)
    const caja = impresora('1', 'Caja')
    conectar([caja], { decodificarImagen })
    mandar(recibo())
    mandar(recibo({ jobId: 'j2' }))
    await esperarResultados(2)
    expect(caja.papeles.map((p) => texto(p).includes(RASTER))).toEqual([true, true])
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('si no se puede bajar, el recibo sale igual, sin logo', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('sin internet') }))
    const caja = impresora('1', 'Caja')
    conectar([caja], { decodificarImagen })
    mandar(recibo())
    await esperarResultados(1)
    expect(resultados()[0].success).toBe(true)
    expect(texto(caja.papeles[0]!)).not.toContain(RASTER)
  })

  it('la comanda no lo lleva ni lo baja, y no adelanta al recibo que lo espera', async () => {
    let llega = (_: Response) => undefined as void
    const fetch = vi.fn(() => new Promise<Response>((r) => (llega = r)))
    vi.stubGlobal('fetch', fetch)
    const caja = impresora('1', 'Caja')
    conectar([caja], { decodificarImagen })
    mandar(recibo({ jobId: 'recibo' }))
    mandar(trabajo({ jobId: 'comanda' }))
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
    expect(resultados()).toHaveLength(0)
    llega(new Response(new Uint8Array([1])))
    await esperarResultados(2)
    expect(resultados().map((r) => r.jobId)).toEqual(['recibo', 'comanda'])
    expect(texto(caja.papeles[1]!)).not.toContain(RASTER)
  })
})
