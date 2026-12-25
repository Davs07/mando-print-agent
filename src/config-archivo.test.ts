import { describe, expect, it } from 'vitest'
import { conValores, hayToken, leerValores } from './config-archivo'
import { explicarFallo } from './explicar'

describe('guardar la configuración', () => {
  it.each([
    'POS-80C',
    'EPSON #2',
    "Impresora de Rosa's",
    'Caja "principal"',
    'EPSON TM-T20 $& $1',
    '\\\\CAJA\\Cocina',
    '  con espacios  ',
  ])('un nombre de impresora como «%s» se lee igual que se escribió', (nombre) => {
    const guardado = conValores('# nota\nPRINTER_NAME=vieja\nLOG_LEVEL=info\n', { PRINTER_NAME: nombre })
    expect(leerValores(guardado).PRINTER_NAME).toBe(nombre.trim())
    expect(guardado).toContain('# nota')
    expect(leerValores(guardado).LOG_LEVEL).toBe('info')
  })

  it('un salto de línea en un valor no puede colar otra variable', () => {
    const guardado = conValores('', { PRINTER_NAME: 'POS\nMANDO_BACKEND_URL=http://otro' })
    expect(leerValores(guardado).MANDO_BACKEND_URL).toBeUndefined()
  })

  it('ignora claves que la ventana no debe tocar', () => {
    expect(leerValores(conValores('', { NODE_OPTIONS: '--inspect', PAPER_WIDTH: '58mm' }))).toEqual({
      PAPER_WIDTH: '58mm',
    })
  })

  it('el token de ejemplo no cuenta como configurado', () => {
    expect(hayToken({ MANDO_AGENT_TOKEN: 'mpag_xxxxxxxxxxxxxxxxxxxx' })).toBe(false)
    expect(hayToken({})).toBe(false)
    expect(hayToken({ MANDO_AGENT_TOKEN: 'mpag_a1b2.c3d4' })).toBe(true)
  })
})

describe('explicar un fallo', () => {
  it.each([
    ["No se pudo imprimir en \"X\": No se pudo abrir la impresora 'X' (codigo 1801) - ese nombre no coincide", 'Windows no encuentra esa impresora'],
    ["La impresora 'POS-80C' esta apagada o desconectada", 'La impresora está apagada o desconectada'],
    ['connect ECONNREFUSED 192.168.1.50:9100', 'La impresora no responde en la red'],
    ['Tiempo de espera agotado conectando a 10.0.0.9:9100', 'La impresora no responde en la red'],
    ['No se pudo abrir el puerto COM3: Opening COM3: Access denied', 'Otro programa está usando la impresora'],
    ['No se pudo abrir el puerto COM3: Opening COM3: File not found', 'No encontramos la impresora en ese puerto'],
    ['La impresora de COM3 dejó de responder a mitad del ticket', 'La impresora se detuvo a mitad del ticket'],
    ['La impresora se quedó sin papel', 'La impresora no tiene papel'],
    ['La impresora tiene la tapa abierta', 'La impresora tiene la tapa abierta'],
    ['La impresora se quedó sin papel a mitad del ticket', 'La impresora se detuvo a mitad del ticket'],
    ['algo nunca visto', 'La impresora no pudo imprimir'],
  ])('%s → %s', (error, titulo) => {
    expect(explicarFallo(error).titulo).toBe(titulo)
    expect(explicarFallo(error).queHacer).not.toBe('')
  })
})
