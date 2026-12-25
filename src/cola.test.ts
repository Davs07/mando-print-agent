import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { ColaDeImpresion, type OpcionesDeCola } from './cola'
import { ErrorDeImpresion } from './errores-impresion'

const apagada = () => new ErrorDeImpresion('ECONNREFUSED', true)
const aMitad = () => new ErrorDeImpresion('dejó de responder a mitad del ticket', false)

const ticket = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  tipo: 'KITCHEN',
  api: { orderId: `pedido-${id}`, ticketType: 'KITCHEN' },
  ...extra,
})
const bytes = (texto: string) => new Uint8Array(Buffer.from(texto, 'latin1'))

let carpeta: string
let archivo: string
const colas: ColaDeImpresion[] = []

beforeEach(() => {
  carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'mando-cola-'))
  archivo = path.join(carpeta, 'cola.json')
})
afterEach(async () => {
  await Promise.all(colas.splice(0).map((c) => c.detener(100)))
  vi.useRealTimers()
  fs.rmSync(carpeta, { recursive: true, force: true })
})

/** Una impresora que falla según la lista y después funciona. Anota lo que salió en papel. */
function impresora(fallos: Error[] = []) {
  const papel: string[] = []
  const imprimir = vi.fn(async (b: Uint8Array) => {
    const fallo = fallos.shift()
    if (fallo) throw fallo
    papel.push(Buffer.from(b).toString('latin1'))
  })
  return { papel, imprimir }
}

function crear(opciones: Partial<OpcionesDeCola> & Pick<OpcionesDeCola, 'imprimir'>): ColaDeImpresion {
  const cola = new ColaDeImpresion({ archivo, esperasMs: [5], ...opciones })
  colas.push(cola)
  return cola
}
const estados = (c: ColaDeImpresion) =>
  Object.fromEntries(c.resumen().map((t) => [t.reimpresionDe ? `copia de ${t.reimpresionDe}` : t.id, t.estado]))

describe('cola: reintentos', () => {
  it('con la impresora apagada espera, reintenta solo y cada ticket sale una vez y en orden', async () => {
    const { papel, imprimir } = impresora([apagada(), apagada(), apagada()])
    const cola = crear({ imprimir })
    const terminados: string[] = []
    cola.on('terminado', (t) => terminados.push(`${t.id}:${t.estado}`))

    cola.agregar(ticket('a'), bytes('A'))
    cola.agregar(ticket('b'), bytes('B'))

    await vi.waitFor(() => expect(papel).toEqual(['A', 'B']))
    // Los fallos intermedios no se anuncian: solo el final de cada uno.
    await vi.waitFor(() => expect(terminados).toEqual(['a:impreso', 'b:impreso']))
  })

  it('si el papel quizá salió NO reintenta: queda por confirmar y el siguiente sigue', async () => {
    const { papel, imprimir } = impresora([aMitad()])
    const cola = crear({ imprimir })
    cola.agregar(ticket('a'), bytes('A'))
    cola.agregar(ticket('b'), bytes('B'))

    await vi.waitFor(() => expect(papel).toEqual(['B']))
    await new Promise((r) => setTimeout(r, 40))
    expect(imprimir).toHaveBeenCalledTimes(2)
    expect(estados(cola)).toEqual({ a: 'por_confirmar', b: 'impreso' })
  })

  it('un error sin clasificar se trata como «quizá salió»', async () => {
    const cola = crear(impresora([new Error('algo raro')]))
    cola.agregar(ticket('a'), bytes('A'))
    await vi.waitFor(() => expect(estados(cola)).toEqual({ a: 'por_confirmar' }))
  })

  it('el mismo envío dos veces se imprime una sola vez', async () => {
    const { papel, imprimir } = impresora()
    const cola = crear({ imprimir })
    expect(cola.agregar(ticket('a'), bytes('A'))).toBe(true)
    await vi.waitFor(() => expect(papel).toHaveLength(1))
    expect(cola.agregar(ticket('a'), bytes('A'))).toBe(false)
    await new Promise((r) => setTimeout(r, 20))
    expect(papel).toEqual(['A'])
  })

  it('un ticket que esperó demasiado vence y no sale solo cuando vuelve la impresora', async () => {
    const { papel, imprimir } = impresora(Array.from({ length: 500 }, apagada))
    const cola = crear({ imprimir, vencimientoMs: 30 })
    cola.agregar(ticket('vieja'), bytes('VIEJA'))
    await vi.waitFor(() => expect(estados(cola)).toEqual({ vieja: 'vencido' }))
    expect(papel).toEqual([])
  })

  it('la prueba pasa delante de lo que espera, no se reintenta y dice el error', async () => {
    const { papel, imprimir } = impresora([apagada(), apagada()])
    const cola = crear({ imprimir, esperasMs: [60_000] })
    cola.agregar(ticket('a'), bytes('A'))
    await vi.waitFor(() => expect(imprimir).toHaveBeenCalledTimes(1))

    await expect(cola.imprimirPrueba(bytes('PRUEBA'))).rejects.toThrow('ECONNREFUSED')
    await cola.imprimirPrueba(bytes('PRUEBA'))
    // Si la prueba salió, la impresora ya funciona: lo que esperaba sale enseguida.
    await vi.waitFor(() => expect(papel).toEqual(['PRUEBA', 'A']))
  })
})

describe('cola: sobrevive a un reinicio', () => {
  it('lo que estaba en espera se imprime al volver a abrir', async () => {
    const antes = crear({ ...impresora([apagada()]), esperasMs: [60_000] })
    antes.agregar(ticket('a'), bytes('A'))
    antes.agregar(ticket('b'), bytes('B'))
    await vi.waitFor(() => expect(antes.resumen().at(-1)?.intentos).toBe(1))
    await antes.detener()

    const { papel, imprimir } = impresora()
    crear({ imprimir }).iniciar()
    await vi.waitFor(() => expect(papel).toEqual(['A', 'B']))
  })

  it('un corte de luz A MITAD de imprimir no duplica: queda por confirmar', async () => {
    const antes = crear({ imprimir: () => new Promise(() => {}) })
    antes.agregar(ticket('a'), bytes('A'))
    // El disco ya dice «imprimiendo» mientras el papel sale: es lo que se lee al volver.
    await vi.waitFor(() => expect(JSON.parse(fs.readFileSync(archivo, 'utf8')).tickets[0].estado).toBe('imprimiendo'))

    const { imprimir } = impresora()
    const despues = crear({ imprimir })
    despues.iniciar()
    await new Promise((r) => setTimeout(r, 30))
    expect(imprimir).not.toHaveBeenCalled()
    expect(estados(despues)).toEqual({ a: 'por_confirmar' })
  })

  it('lo de hace horas no sale al encender el equipo', async () => {
    fs.writeFileSync(
      archivo,
      JSON.stringify({
        version: 1,
        tickets: [{ ...ticket('almuerzo'), estado: 'en_espera', recibido: Date.now() - 3 * 3_600_000, intentos: 1, bytes: 'QQ==' }],
      }),
    )
    const { imprimir } = impresora()
    const cola = crear({ imprimir })
    cola.iniciar()
    await new Promise((r) => setTimeout(r, 30))
    expect(imprimir).not.toHaveBeenCalled()
    expect(estados(cola)).toEqual({ almuerzo: 'vencido' })
  })

  it.each(['', '{"tick', '{}', 'null'])('un archivo dañado (%j) no impide arrancar ni imprimir', async (contenido) => {
    fs.writeFileSync(archivo, contenido)
    const { papel, imprimir } = impresora()
    crear({ imprimir }).agregar(ticket('a'), bytes('A'))
    await vi.waitFor(() => expect(papel).toEqual(['A']))
  })

  it('si no se puede escribir en el disco, se imprime igual', async () => {
    // Una carpeta donde debería ir el archivo: toda escritura falla.
    fs.mkdirSync(archivo)
    const { papel, imprimir } = impresora()
    const cola = new ColaDeImpresion({ imprimir, archivo })
    colas.push(cola)
    cola.agregar(ticket('a'), bytes('A'))
    await vi.waitFor(() => expect(papel).toEqual(['A']))
  })

  it('detener espera al ticket que está en la impresora y deja el resto para después', async () => {
    let soltar = () => {}
    const imprimir = vi.fn(() => new Promise<void>((r) => (soltar = r)))
    const cola = crear({ imprimir })
    cola.agregar(ticket('a'), bytes('A'))
    cola.agregar(ticket('b'), bytes('B'))
    await vi.waitFor(() => expect(imprimir).toHaveBeenCalledTimes(1))

    const parada = cola.detener()
    soltar()
    await parada
    expect(estados(cola)).toEqual({ a: 'impreso', b: 'en_espera' })
    expect(imprimir).toHaveBeenCalledTimes(1)
  })
})

describe('cola: acciones de la persona', () => {
  it('reimprimir una comanda impresa sale marcada para que cocina no la prepare dos veces', async () => {
    const { papel, imprimir } = impresora()
    const cola = crear({ imprimir })
    cola.agregar(ticket('a'), bytes('A'))
    await vi.waitFor(() => expect(papel).toHaveLength(1))
    expect(cola.reimprimir('a')).toBe(true)
    await vi.waitFor(() => expect(papel).toHaveLength(2))
    expect(papel[1]).toContain('** REIMPRESION **')
    expect(papel[1]!.endsWith('A')).toBe(true)

    // Reimprimir la copia no acumula marcas.
    const copia = cola.resumen()[0]!
    cola.reimprimir(copia.id)
    await vi.waitFor(() => expect(papel).toHaveLength(3))
    expect(papel[2]).toBe(papel[1])
  })

  it('un comprobante reimpreso sale idéntico, y uno vencido sale sin marca porque nunca salió', async () => {
    // Llega ya viejo en vez de esperar un vencimiento de milisegundos: con el disco
    // ocupado, la copia también vencía y el test fallaba sin que hubiera un error.
    const viejo = { ...ticket('v'), estado: 'en_espera', recibido: Date.now() - 31 * 60_000, intentos: 1, bytes: Buffer.from('V').toString('base64') }
    fs.writeFileSync(archivo, JSON.stringify({ version: 1, tickets: [viejo] }))
    const { papel, imprimir } = impresora()
    const cola = crear({ imprimir })
    expect(estados(cola)).toEqual({ v: 'vencido' })
    cola.reimprimir('v')
    await vi.waitFor(() => expect(papel).toEqual(['V']))

    cola.agregar(ticket('r', { tipo: 'RECEIPT' }), bytes('R'))
    await vi.waitFor(() => expect(papel).toHaveLength(2))
    cola.reimprimir('r')
    await vi.waitFor(() => expect(papel).toEqual(['V', 'R', 'R']))
  })

  it('la reimpresión no se le informa a la API como un trabajo suyo', async () => {
    const { papel, imprimir } = impresora()
    const cola = crear({ imprimir })
    cola.agregar(ticket('a'), bytes('A'))
    await vi.waitFor(() => expect(papel).toHaveLength(1))
    const fin = new Promise<{ api?: unknown }>((r) => cola.once('terminado', r))
    cola.reimprimir('a')
    expect((await fin).api).toBeUndefined()
  })

  it('confirmar y descartar cierran el ticket; lo que está saliendo no se puede tocar', async () => {
    const cola = crear(impresora([aMitad(), aMitad()]))
    cola.agregar(ticket('a'), bytes('A'))
    cola.agregar(ticket('b'), bytes('B'))
    await vi.waitFor(() => expect(estados(cola)).toEqual({ a: 'por_confirmar', b: 'por_confirmar' }))
    expect(cola.confirmarQueSalio('a')).toBe(true)
    expect(cola.descartar('b')).toBe(true)
    expect(estados(cola)).toEqual({ a: 'impreso', b: 'descartado' })
    expect(cola.descartar('a')).toBe(false)
    expect(cola.reimprimir('no-existe')).toBe(false)
  })

  it('no guarda datos de clientes más de un día ni entrega los bytes a la ventana', async () => {
    const viejo = { ...ticket('ayer'), estado: 'impreso', recibido: Date.now() - 25 * 3_600_000, intentos: 1, bytes: 'QQ==' }
    fs.writeFileSync(archivo, JSON.stringify({ version: 1, tickets: [viejo] }))
    const cola = crear(impresora())
    expect(cola.resumen()).toEqual([])
    expect(fs.readFileSync(archivo, 'utf8')).not.toContain('ayer')
    cola.agregar(ticket('hoy'), bytes('H'))
    expect(cola.resumen()[0]).not.toHaveProperty('bytes')
  })
})
