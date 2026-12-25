import { describe, expect, it } from 'vitest'
import type { EstadoDeLaApp, TicketEnPantalla } from '../electron/ipc-types'
import { nombreDelTicket, resumirEstado } from '../ui/estado'

const enEspera = { estado: 'en_espera' } as TicketEnPantalla

function app(cambios: Partial<EstadoDeLaApp> = {}): EstadoDeLaApp {
  return {
    version: '1.5.0',
    conexion: { estado: 'conectado' },
    impresora: { nombre: 'POS-80C', tipo: 'windows', papel: '80mm', estado: 'lista' },
    tickets: [],
    actualizacion: { estado: 'ninguna' },
    iniciarConWindows: true,
    ...cambios,
  }
}
const conFalla = (tickets: TicketEnPantalla[]) =>
  app({
    tickets,
    impresora: { nombre: 'X', tipo: 'network', papel: '80mm', estado: 'falla', error: 'connect ECONNREFUSED' },
  })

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

  it('la impresora falla sin nada esperando: ofrece probarla, no «reintentar» nada', () => {
    expect(resumirEstado(conFalla([])).accion?.tipo).toBe('prueba')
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
