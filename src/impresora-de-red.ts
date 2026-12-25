import * as net from 'net'
import type { Printer } from './printer'
import { ErrorDeImpresion } from './errores-impresion'

/**
 * Impresora de red (Ethernet / WiFi) — TCP, puerto 9100.
 *
 * Por TCP una ticketera sin papel acepta el ticket igual: el agente lo daba por
 * impreso y la comanda se perdía. Por eso se le pregunta ANTES de mandar nada (sin
 * papel o con la tapa abierta, el ticket espera: seguro que no salió) y DESPUÉS,
 * hasta que dice que terminó.
 *
 * ⚠️ No todas contestan. A la que no contesta se le imprime sin preguntar, como
 * siempre: dejar un local sin tickets por una consulta sería peor que no saber.
 */

/** `DLE EOT n`: se contesta al momento, aunque esté imprimiendo o sin papel. */
const PEDIR_ESTADO = Buffer.from([0x10, 0x04, 1, 0x10, 0x04, 2, 0x10, 0x04, 4])
/** `GS r 1`: espera su turno detrás del ticket, así que la respuesta es «ya lo imprimí». */
const PEDIR_CONFIRMACION = Buffer.from([0x1d, 0x72, 1])

// Los bits fijos de cada respuesta permiten distinguirlas.
const esEstado = (b: number): boolean => (b & 0x93) === 0x12
const esConfirmacion = (b: number): boolean => (b & 0x90) === 0

export interface TiemposDeRed {
  /** Cuánto se espera la respuesta de estado. */
  estadoMs: number
  /** Cada cuánto se mira el estado mientras imprime. */
  sondeoMs: number
  /** Máximo esperando a que termine. */
  confirmarMs: number
}
const TIEMPOS: TiemposDeRed = { estadoMs: 1_000, sondeoMs: 500, confirmarMs: 10_000 }

/** Dos silencios seguidos sin haber contestado nunca: no sabe contestar. */
const SILENCIOS_PARA_RENDIRSE = 2

export class NetworkPrinter implements Printer {
  private contestaEstado: boolean | null = null
  private confirma: boolean | null = null
  private silencios = 0

  constructor(
    private readonly host: string,
    private readonly port: number,
    private readonly timeoutMs = 5000,
    private readonly tiempos: TiemposDeRed = TIEMPOS,
  ) {}

  async print(bytes: Uint8Array): Promise<void> {
    const conexion = await this.abrir()
    try {
      await this.exigirLista(conexion)
      await conexion.escribir(Buffer.from(bytes), this.timeoutMs)
      await this.esperarElPapel(conexion)
    } finally {
      conexion.cerrar()
    }
  }

  async comprobar(): Promise<void> {
    const conexion = await this.abrir()
    try {
      await this.exigirLista(conexion)
    } finally {
      conexion.cerrar()
    }
  }

  private abrir(): Promise<Conexion> {
    return new Promise((resolve, reject) => {
      const donde = `${this.host}:${this.port}`
      const limite = setTimeout(
        () => fallar(Object.assign(new Error('sin respuesta'), { code: 'ETIMEDOUT' })),
        this.timeoutMs,
      )
      const fallar = (err: Error) => {
        clearTimeout(limite)
        socket.destroy()
        // Antes de conectar no pudo salir nada.
        reject(new ErrorDeImpresion(explicarFalloDeRed(err, donde), true))
      }
      const socket = net.createConnection({ host: this.host, port: this.port }, () => {
        clearTimeout(limite)
        resolve(conexion)
      })
      const conexion = new Conexion(socket, donde, fallar)
    })
  }

  /** Lanza si está sin papel, abierta o en pausa. Todavía no se mandó el ticket. */
  private async exigirLista(conexion: Conexion): Promise<void> {
    if (this.contestaEstado === false) return
    const estado = await this.preguntar(conexion)
    if (!estado) {
      if (this.contestaEstado === null && ++this.silencios >= SILENCIOS_PARA_RENDIRSE) this.contestaEstado = false
      // Colgó antes de recibir el ticket. Si es que no le gusta la pregunta, a la
      // tercera se le manda sin preguntar.
      if (conexion.rota || conexion.cerrada) {
        throw new ErrorDeImpresion(conexion.porQueSeCorto ?? `La impresora ${conexion.donde} cortó la conexión`, true)
      }
      return
    }
    this.contestaEstado = true
    const problema = problemaDe(estado)
    if (problema) throw new ErrorDeImpresion(problema, true)
  }

  /** El ticket ya se mandó: desde aquí, cualquier fallo es «quizá salió». */
  private async esperarElPapel(conexion: Conexion): Promise<void> {
    if (this.contestaEstado !== true) return
    if (this.confirma !== false) conexion.preguntar(PEDIR_CONFIRMACION)

    const limite = Date.now() + this.tiempos.confirmarMs
    for (;;) {
      const termino = (await conexion.leer(esConfirmacion, 1, this.tiempos.sondeoMs)).length > 0
      if (termino) this.confirma = true

      const estado = await this.preguntar(conexion)
      if (conexion.porQueSeCorto) throw new ErrorDeImpresion(conexion.porQueSeCorto, false)
      const problema = estado && problemaDe(estado)
      if (problema) throw new ErrorDeImpresion(`${problema} a mitad del ticket`, false)
      // Colgó ella, sin error: recibió todo.
      if (termino || conexion.cerrada) return
      if (estado && this.confirma === false) return

      if (Date.now() >= limite) {
        if (!estado) {
          throw new ErrorDeImpresion(`La impresora ${conexion.donde} dejó de responder a mitad del ticket`, false)
        }
        // Encendida y con papel, pero no contesta a esto: no se le pregunta más.
        if (this.confirma === null) this.confirma = false
        return
      }
    }
  }

  private async preguntar(conexion: Conexion): Promise<number[] | null> {
    conexion.olvidar(esEstado)
    conexion.preguntar(PEDIR_ESTADO)
    const estado = await conexion.leer(esEstado, 3, this.tiempos.estadoMs)
    return estado.length === 3 ? estado : null
  }
}

function problemaDe([general = 0, causa = 0, papel = 0]: number[]): string | null {
  // La tapa primero: con ella abierta muchas dicen también «sin papel».
  if (causa & 0x04) return 'La impresora tiene la tapa abierta'
  if (papel & 0x60 || causa & 0x20) return 'La impresora se quedó sin papel'
  if (general & 0x08 || causa & 0x40) return 'La impresora está en pausa o con un error'
  return null
}

/**
 * El error de red, en palabras: viaja al panel, donde lo lee quien está cobrando.
 * El código va al final, para soporte y para `explicar.ts`.
 */
function explicarFalloDeRed(err: Error, donde: string): string {
  const codigo = (err as NodeJS.ErrnoException).code
  if (!codigo) return err.message
  const causa: Record<string, string> = {
    ECONNREFUSED: `La impresora ${donde} no aceptó la conexión. Revisa que esté encendida y que ese puerto sea el correcto.`,
    EHOSTUNREACH: `No se encontró la impresora ${donde}. Revisa su IP y que esté en la misma red que este equipo.`,
    ENETUNREACH: `No se encontró la impresora ${donde}. Revisa que este equipo esté en la misma red.`,
    ETIMEDOUT: `La impresora ${donde} no respondió. Revisa que esté encendida y en la misma red.`,
    ECONNRESET: `La conexión con la impresora ${donde} se cortó a medias. Revisa el papel.`,
  }
  return `${causa[codigo] ?? `No se pudo imprimir en ${donde}.`} (${codigo})`
}

/** Un socket con las respuestas guardadas hasta que alguien las lea. */
class Conexion {
  rota: Error | null = null
  cerrada = false
  private recibido: number[] = []
  private despertar: (() => void) | null = null
  private alEstancarse: () => void = () => undefined

  get porQueSeCorto(): string | null {
    return this.rota && explicarFalloDeRed(this.rota, this.donde)
  }

  constructor(
    private readonly socket: net.Socket,
    readonly donde: string,
    alFallar: (err: Error) => void,
  ) {
    socket.on('data', (datos: Buffer) => {
      this.recibido.push(...datos)
      this.despertar?.()
    })
    socket.on('error', (err) => {
      this.rota = err
      alFallar(err)
      this.despertar?.()
    })
    // Cuenta solo el tiempo sin avanzar: un ticket largo en una lenta no es un fallo.
    socket.on('timeout', () => this.alEstancarse())
    socket.on('close', () => {
      this.cerrada = true
      this.despertar?.()
    })
  }

  escribir(datos: Buffer, limiteMs: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const terminar = (err?: Error | null) => {
        this.socket.setTimeout(0)
        this.despertar = null
        if (err) reject(new ErrorDeImpresion(explicarFalloDeRed(err, this.donde), false))
        else resolve()
      }
      this.alEstancarse = () =>
        terminar(new Error(`La impresora ${this.donde} dejó de responder a mitad del ticket`))
      this.socket.setTimeout(limiteMs)
      this.despertar = () => {
        if (this.rota || this.cerrada) terminar(this.rota ?? new Error('La impresora cortó a mitad del ticket'))
      }
      this.socket.write(datos, terminar)
    })
  }

  /** Sin esperar: si no se pudo mandar, tampoco habrá respuesta. */
  preguntar(datos: Buffer): void {
    if (!this.rota && !this.cerrada) this.socket.write(datos, () => undefined)
  }

  olvidar(cual: (b: number) => boolean): void {
    this.recibido = this.recibido.filter((b) => !cual(b))
  }

  /** Hasta `cuantos` bytes de los que interesan; menos si se acaba el tiempo o se corta. */
  leer(cual: (b: number) => boolean, cuantos: number, ms: number): Promise<number[]> {
    return new Promise((resolve) => {
      const mirar = (acabo: boolean) => {
        const utiles = this.recibido.filter(cual)
        if (utiles.length < cuantos && !acabo && !this.rota && !this.cerrada) return
        clearTimeout(limite)
        this.despertar = null
        this.olvidar(cual)
        resolve(utiles.slice(0, cuantos))
      }
      const limite = setTimeout(() => mirar(true), ms)
      this.despertar = () => mirar(false)
      mirar(false)
    })
  }

  cerrar(): void {
    // Termina de mandar lo pendiente y cuelga. Nunca a la fuerza por tiempo: a una
    // lenta le cortaría el ticket. Solo si deja de avanzar, para no dejarla ocupada.
    this.alEstancarse = () => this.socket.destroy()
    this.socket.setTimeout(10_000)
    this.socket.end()
  }
}
