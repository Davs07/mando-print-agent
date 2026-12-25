import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { loadConfig } from './config'
import { conValores, leerValores } from './config-archivo'
import { rgbaDesdeBgraPremultiplicado } from './logo'
import { crearImpresoras } from './printer'

const SIN_ARCHIVO_ENV = '/mando/no-existe/.env'
const deImpresora = (k: string) => /^(PRINTER|SERIAL_|PAPER_WIDTH|MANDO_)/.test(k)
let antes: NodeJS.ProcessEnv

beforeEach(() => {
  antes = { ...process.env }
  for (const k of Object.keys(process.env)) if (deImpresora(k)) delete process.env[k]
  process.env.MANDO_AGENT_TOKEN = 'mpag_abc123'
})
afterEach(() => {
  for (const k of Object.keys(process.env)) if (deImpresora(k)) delete process.env[k]
  Object.assign(process.env, antes)
})

describe('impresoras de la configuración', () => {
  it('la de siempre es la principal: un agente actualizado no pierde nada', () => {
    Object.assign(process.env, { PRINTER_TYPE: 'windows', PRINTER_NAME: 'POS-80C', PAPER_WIDTH: '58mm' })
    const { impresoras, printerName } = loadConfig(SIN_ARCHIVO_ENV)
    expect(impresoras).toHaveLength(1)
    expect(impresoras[0]).toMatchObject({ id: '1', nombre: 'Principal', printerType: 'windows', printerName: 'POS-80C', paperWidth: '58mm' })
    expect(printerName).toBe('POS-80C')
  })

  it('una por USB y otra por red', () => {
    Object.assign(process.env, {
      PRINTER_LABEL: 'Caja', PRINTER_TYPE: 'windows', PRINTER_NAME: 'POS-80C',
      PRINTER2_LABEL: 'Barra', PRINTER2_TYPE: 'network', PRINTER2_HOST: '192.168.1.50', PRINTER2_PAPER_WIDTH: '58mm',
    })
    expect(loadConfig(SIN_ARCHIVO_ENV).impresoras).toMatchObject([
      { id: '1', nombre: 'Caja', printerType: 'windows', paperWidth: '80mm' },
      { id: '2', nombre: 'Barra', printerType: 'network', printerHost: '192.168.1.50', printerPort: 9100, paperWidth: '58mm' },
    ])
  })

  it('una quitada deja su puesto vacío y las demás conservan el suyo', () => {
    Object.assign(process.env, { PRINTER2_TYPE: '', PRINTER2_HOST: '192.168.1.50', PRINTER3_TYPE: 'file' })
    expect(loadConfig(SIN_ARCHIVO_ENV).impresoras.map((i) => [i.id, i.nombre])).toEqual([['1', 'Principal'], ['3', 'Impresora 3']])
  })

  it('el error dice de qué impresora es', () => {
    process.env.PRINTER2_TYPE = 'bluetooth'
    expect(() => loadConfig(SIN_ARCHIVO_ENV)).toThrow('PRINTER2_TYPE inválido')
  })

  it('una mal configurada no deja sin imprimir a la otra', async () => {
    Object.assign(process.env, { PRINTER_TYPE: 'file', PRINTER_FILE_PATH: '/dev/null', PRINTER2_LABEL: 'Barra', PRINTER2_TYPE: 'network' })
    const { impresoras, problemas } = await crearImpresoras(loadConfig(SIN_ARCHIVO_ENV).impresoras)
    expect(problemas).toEqual([expect.stringMatching(/^Barra: /)])
    await expect(impresoras[1]!.printer.print(new Uint8Array())).rejects.toThrow()
  })

  it('si ninguna sirve, avisa en vez de quedarse conectado sin poder imprimir', async () => {
    process.env.PRINTER_TYPE = 'network'
    await expect(crearImpresoras(loadConfig(SIN_ARCHIVO_ENV).impresoras)).rejects.toThrow('PRINTER_HOST')
  })
})

it('la ventana puede guardar los datos de las cuatro, y quitar una la deja sin tipo', () => {
  const datos = { PRINTER_LABEL: 'Caja #1', PRINTER2_LABEL: "Barra d'Oro", PRINTER2_TYPE: 'network', PRINTER4_SERIAL_PATH: 'COM3' }
  const guardado = conValores('', datos)
  expect(leerValores(guardado)).toEqual(datos)
  expect(leerValores(conValores(guardado, { PRINTER2_TYPE: '' })).PRINTER2_TYPE).toBe('')
})

it('los píxeles de Electron pasan a RGBA sin oscurecer los bordes', () => {
  const rgba = rgbaDesdeBgraPremultiplicado(new Uint8Array([0, 0, 255, 255, 64, 0, 0, 128, 9, 9, 9, 0]))
  expect([...rgba]).toEqual([255, 0, 0, 255, 0, 0, 128, 128, 0, 0, 0, 0])
})
