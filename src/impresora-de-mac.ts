import { spawn } from 'child_process'
import type { Printer } from './printer'
import { ErrorDeImpresion } from './errores-impresion'

/**
 * Impresora agregada en un Mac (el cable USB, casi siempre): por su sistema de
 * impresión, con `lp` y los bytes tal cual (`-o raw`).
 *
 * `lp` acepta el ticket aunque la impresora esté apagada: macOS lo guarda y lo manda
 * cuando vuelve. Eso sería una segunda cola detrás de la nuestra, sin avisar a nadie
 * y sin vencimiento. Por eso se mira si salió y, si no, se retira y lo reintenta la
 * cola del agente.
 */

interface Salida {
  /** `null`: no terminó a tiempo y se cortó. */
  codigo: number | null
  texto: string
}
export type Correr = (comando: string, args: string[], entrada?: Uint8Array) => Promise<Salida>

export interface TiemposDeMac {
  sondeoMs: number
  /** Cuánto se le da a la impresora para contestar antes de darla por apagada. */
  conectarMs: number
  /** Máximo esperando a que termine de recibir el ticket. */
  terminarMs: number
}
const TIEMPOS: TiemposDeMac = { sondeoMs: 250, conectarMs: 3_000, terminarMs: 15_000 }

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms))

export class MacPrinter implements Printer {
  constructor(
    private readonly nombre: string,
    private readonly tiempos: TiemposDeMac = TIEMPOS,
    /** Para probar sin tocar las impresoras del equipo. */
    private readonly correr: Correr = correrDeVerdad,
  ) {}

  async print(bytes: Uint8Array): Promise<void> {
    await this.comprobar()
    const envio = await this.correr('/usr/bin/lp', ['-d', this.nombre, '-o', 'raw', '-t', 'Mando'], bytes)
    if (envio.codigo !== 0) throw this.error(envio.texto || 'macOS no aceptó el ticket', envio.codigo !== null)

    const trabajo = envio.texto.split(/\s+/).find((p) => p.startsWith(`${this.nombre}-`))
    // Aceptado, aunque no se sepa cuál es: macOS lo imprime.
    if (!trabajo) return

    const inicio = Date.now()
    for (;;) {
      if (!(await this.sigueEnCola(trabajo))) {
        if (await this.loCancelaron(trabajo)) throw this.error('macOS canceló el ticket', false)
        return
      }
      const { enPausa, conectando } = await this.estado()
      const pasaron = Date.now() - inicio
      if (enPausa) return this.retirar(trabajo, 'La impresora está en pausa o con un error', true)
      if (conectando && pasaron >= this.tiempos.conectarMs) {
        return this.retirar(trabajo, 'La impresora está apagada o desconectada', true)
      }
      if (pasaron >= this.tiempos.terminarMs) {
        return this.retirar(trabajo, 'La impresora dejó de responder a mitad del ticket', false)
      }
      await esperar(this.tiempos.sondeoMs)
    }
  }

  /** Que exista y no esté en pausa. Apagada no se sabe hasta mandarle algo. */
  async comprobar(): Promise<void> {
    const { existe, enPausa } = await this.estado()
    if (!existe) throw this.error('ese nombre no coincide con ninguna impresora de este Mac', true)
    if (enPausa) throw this.error('La impresora está en pausa o con un error', true)
  }

  private async retirar(trabajo: string, motivo: string, noSalio: boolean): Promise<void> {
    await this.correr('/usr/bin/cancel', [trabajo])
    // Si no se pudo quitar, macOS todavía puede imprimirlo: no se reintenta solo.
    if (await this.sigueEnCola(trabajo)) throw this.error(motivo, false)
    // La encendieron justo ahora y terminó antes de poder quitarlo. Reintentarlo lo
    // sacaría dos veces.
    if (!(await this.loCancelaron(trabajo))) return
    throw this.error(motivo, noSalio)
  }

  private async sigueEnCola(trabajo: string): Promise<boolean> {
    const { texto } = await this.correr('/usr/bin/lpstat', ['-W', 'not-completed', '-o', this.nombre])
    return texto.split('\n').some((linea) => linea.split(/\s+/)[0] === trabajo)
  }

  /** Salir de la cola no es haberse impreso: alguien pudo cancelarlo, o macOS darlo por perdido. */
  private async loCancelaron(trabajo: string): Promise<boolean> {
    const { texto } = await this.correr('/usr/bin/lpstat', ['-l', '-W', 'completed', '-o', this.nombre])
    const lineas = texto.split('\n')
    const inicio = lineas.findIndex((linea) => linea.split(/\s+/)[0] === trabajo)
    // Debajo de cada trabajo van sus detalles, con sangría.
    const alerta = inicio < 0 ? '' : (lineas.slice(inicio + 1, inicio + 4).find((l) => /^\s+Alerts:/.test(l)) ?? '')
    // `processing-to-stop-point` no cuenta: así queda también uno que salió bien.
    return /cancel|abort/.test(alerta)
  }

  private async estado(): Promise<{ existe: boolean; enPausa: boolean; conectando: boolean }> {
    const { codigo, texto } = await this.correr('/usr/bin/lpoptions', ['-p', this.nombre])
    const motivos = /printer-state-reasons=(\S+)/.exec(texto)?.[1] ?? ''
    return {
      existe: codigo === 0 && /printer-state=\d/.test(texto),
      // 5 = detenida (IPP): macOS guarda los tickets y no manda ninguno.
      enPausa: /printer-state=5/.test(texto),
      // Todavía abriendo la conexión: no le llegó ni un byte.
      conectando: motivos.split(',').includes('connecting-to-device'),
    }
  }

  private error(motivo: string, noSalio: boolean): ErrorDeImpresion {
    return new ErrorDeImpresion(`No se pudo imprimir en "${this.nombre}": ${motivo}`, noSalio)
  }
}

function correrDeVerdad(comando: string, args: string[], entrada?: Uint8Array): Promise<Salida> {
  return new Promise((resolve, reject) => {
    const proceso = spawn(comando, args, { timeout: 10_000 })
    let texto = ''
    proceso.stdout.on('data', (d: Buffer) => (texto += d.toString()))
    proceso.stderr.on('data', (d: Buffer) => (texto += d.toString()))
    proceso.on('error', reject)
    proceso.on('close', (codigo) => resolve({ codigo, texto: texto.trim() }))
    // Si `lp` termina antes de leer (impresora desconocida), el aviso es su salida.
    proceso.stdin.on('error', () => undefined)
    proceso.stdin.end(entrada ? Buffer.from(entrada) : undefined)
  })
}
