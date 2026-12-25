import { describe, expect, it } from 'vitest'
import type { EstadoDeLaApp, ImpresoraEnPantalla, TicketEnPantalla } from '../electron/ipc-types'
import { nombreDelTicket, resumirEstado } from '../ui/estado'

const enEspera = { estado: 'en_espera', impresoraId: '1' } as TicketEnPantalla
const impresora = (cambios: Partial<ImpresoraEnPantalla> = {}): ImpresoraEnPantalla => ({
  id: '1',
  nombre: 'Principal',
  destino: 'POS-80C',
  tipo: 'windows',
  papel: '80mm',
  estado: 'lista',
  ...cambios,
})
const rota = { estado: 'falla', error: 'connect ECONNREFUSED' } as const

function app(cambios: Partial<EstadoDeLaApp> = {}): EstadoDeLaApp {
  return {
    version: '1.5.0',
    conexion: { estado: 'conectado' },
    impresoras: [impresora()],
    tickets: [],
    actualizacion: { estado: 'ninguna' },
    iniciarConWindows: true,
    ...cambios,
  }
}
const conFalla = (tickets: TicketEnPantalla[]) =>
  app({ tickets, impresoras: [impresora({ tipo: 'network', ...rota })] })

describe('lo primero que dice la ventana', () => {
  it('todo bien: ofrece la prueba', () => {
    expect(resumirEstado(app())).toMatchObject({ tono: 'bien', accion: { tipo: 'prueba' } })
  })

  it('la impresora falla con tickets esperando: los cuenta y ofrece reintentar', () => {
    const r = resumirEstado(conFalla([enEspera, enEspera]))
    expect(r.detalle).toContain('2 tickets esperan y saldrán solos')
    expect(r.accion?.tipo).toBe('reintentar')
    expect(resumirEstado(conFalla([enEspera])).detalle).toContain('1 ticket espera y saldrá solo')
  })

  it('mientras reintenta sigue contándolo: el aviso no parpadea', () => {
    const r = resumirEstado(conFalla([{ ...enEspera, estado: 'imprimiendo' }, enEspera]))
    expect(r.detalle).toContain('2 tickets esperan')
    expect(r.accion?.tipo).toBe('reintentar')
  })

  it('la impresora falla sin nada esperando: ofrece probarla, no «reintentar» nada', () => {
    expect(resumirEstado(conFalla([])).accion?.tipo).toBe('prueba')
  })

  it('con dos, dice cuál falla, cuenta solo lo suyo y aclara que la otra sigue', () => {
    const caja = impresora({ nombre: 'Caja' })
    const barra = impresora({ id: '2', nombre: 'Barra', ...rota })
    const deLaBarra = { ...enEspera, impresoraId: '2' }
    const r = resumirEstado(app({ impresoras: [caja, barra], tickets: [enEspera, deLaBarra] }))
    expect(r.titulo).toBe('Barra: la impresora no responde en la red')
    expect(r.detalle).toContain('1 ticket espera y saldrá solo. La otra sigue imprimiendo.')

    const sinCola = resumirEstado(app({ impresoras: [caja, barra], tickets: [enEspera] }))
    expect(sinCola.accion).toEqual({ tipo: 'prueba', texto: 'Imprimir prueba', impresoraId: '2' })
    const lasDos = resumirEstado(app({ impresoras: [{ ...caja, ...rota }, barra] }))
    expect(lasDos.titulo).toMatch(/^Caja/)
    expect(lasDos.detalle).not.toContain('sigue')
  })

  it('nunca dice «lista» sin conexión con Mando', () => {
    for (const estado of ['conectando', 'sin_conexion', 'rechazado', 'error', 'sin_configurar'] as const) {
      expect(resumirEstado(app({ conexion: { estado } })).tono).not.toBe('bien')
    }
  })

  it('distingue los documentos que se parecen', () => {
    expect(nombreDelTicket({ tipo: 'RECEIPT', preventa: true })).toBe('Precuenta')
    expect(nombreDelTicket({ tipo: 'RECEIPT' })).toBe('Comprobante')
    expect(nombreDelTicket({ tipo: 'ELECTRONIC', tipoDoc: '01' })).toBe('Factura')
    expect(nombreDelTicket({ tipo: 'ELECTRONIC', tipoDoc: '03' })).toBe('Boleta')
  })
})
