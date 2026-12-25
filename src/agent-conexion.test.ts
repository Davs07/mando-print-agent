import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createServer, type Server as ServidorHttp } from 'http'
import type { AddressInfo } from 'net'
import { Server } from 'socket.io'
import { PrintAgent } from './agent'
import type { PrintAgentConfig } from './config'

/**
 * El agente contra un socket.io de verdad que se comporta como
 * `print-agent.gateway.ts`: acepta el socket, valida DESPUÉS y, si falla, corta
 * con `disconnect(true)`. Con el cliente simulado esto no se ve.
 */
let http: ServidorHttp
let io: Server
let agente: PrintAgent
let validar: () => boolean
let conexiones: number
let resultados: any[]

const configDe = (puerto: number): PrintAgentConfig => ({
  token: 'mpag_test',
  backendUrl: `http://127.0.0.1:${puerto}`,
  printerType: 'file',
  printerPort: 9100,
  serialBaudRate: 9600,
  heartbeatIntervalMs: 25_000,
  paperWidth: '80mm',
  logLevel: 'error',
  impresoras: [],
})

beforeEach(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {})
  conexiones = 0
  resultados = []
  validar = () => true
  http = createServer()
  io = new Server(http)
  io.of('/print-agent').on('connection', async (cliente) => {
    conexiones += 1
    let validado = false
    cliente.on('agent:heartbeat', (_d, ack) => {
      if (validado) ack?.({ success: true })
    })
    cliente.on('print:result', (r) => resultados.push(r))
    await new Promise((r) => setTimeout(r, 30))
    if (!validar()) return cliente.disconnect(true)
    validado = true
  })
  await new Promise<void>((r) => http.listen(0, '127.0.0.1', r))
  agente = new PrintAgent(configDe((http.address() as AddressInfo).port), { print: vi.fn(async () => {}) })
})
afterEach(async () => {
  await agente.detener(100)
  await io.close()
  vi.restoreAllMocks()
})

describe('conexión con Mando', () => {
  it('si Mando rechaza una vez por una falla pasajera, el agente vuelve solo', async () => {
    const estados: string[] = []
    agente.on('status', (e) => estados.push(e.status))
    validar = () => conexiones > 1
    agente.connect()

    await vi.waitFor(() => expect(estados).toContain('rejected'), { timeout: 3_000 })
    await vi.waitFor(() => expect(estados.at(-1)).toBe('connected'), { timeout: 10_000, interval: 50 })
    expect(conexiones).toBe(2)
  }, 15_000)

  it('con un código equivocado nunca anuncia «conectado»', async () => {
    const estados: string[] = []
    agente.on('status', (e) => estados.push(e.status))
    validar = () => false
    agente.connect()
    await vi.waitFor(() => expect(estados).toContain('rejected'), { timeout: 3_000 })
    expect(estados).not.toContain('connected')
  })

  it('el resultado llega a la API con los cuatro tiempos y sin repetirse', async () => {
    agente.connect()
    await vi.waitFor(() => expect(conexiones).toBe(1), { timeout: 3_000 })
    const trabajo = {
      jobId: 'j1',
      orderId: 'o1',
      ticketType: 'KITCHEN',
      paperWidth: '80mm',
      order: { code: '0128', table: { name: 'Mesa 6' }, items: [{ quantity: 1, menuItem: { name: 'Ceviche' } }] },
      branding: { businessName: 'DON CEVICHON' },
      timestamp: new Date().toISOString(),
    }
    io.of('/print-agent').emit('print:job', trabajo)
    io.of('/print-agent').emit('print:job', trabajo)
    await vi.waitFor(() => expect(resultados).toHaveLength(1), { timeout: 3_000 })
    await new Promise((r) => setTimeout(r, 50))
    expect(resultados).toHaveLength(1)
    expect(resultados[0]).toMatchObject({ jobId: 'j1', orderId: 'o1', ticketType: 'KITCHEN', success: true })
    for (const campo of ['codificarMs', 'esperaMs', 'imprimirMs', 'totalMs']) {
      expect(resultados[0].tiempos[campo]).toBeGreaterThanOrEqual(0)
    }
    expect(agente.tickets()[0]).toMatchObject({
      referencia: 'Pedido 0128',
      detalle: 'Mesa 6',
      negocio: 'DON CEVICHON',
    })
  })
})
