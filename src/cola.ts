import { EventEmitter } from 'events'
import { randomUUID } from 'crypto'
import * as fs from 'fs'
import * as path from 'path'
import { mensajeDe, seguroQueNoSalio } from './errores-impresion'

/**
 * La cola de impresión, guardada en disco.
 *
 * POR QUÉ EXISTE: la API manda cada ticket UNA vez y el panel lo da por impreso
 * en cuanto lo envía; nadie escucha si falló. Si la impresora estaba apagada, la
 * comanda se perdía y cocina no se enteraba. El único que puede arreglarlo es
 * este agente.
 *
 * LAS DOS REGLAS:
 *  1. Un ticket que seguro no salió se reintenta solo, en orden, hasta que
 *     salga o venza.
 *  2. Un ticket que QUIZÁ salió no se reintenta nunca solo: queda «por
 *     confirmar» y decide una persona. Vale también para el corte de luz a mitad
 *     de impresión: por eso «imprimiendo» se escribe en disco ANTES de mandar.
 */

export type EstadoDeTicket =
  | 'en_espera'
  | 'imprimiendo'
  | 'impreso'
  | 'por_confirmar'
  | 'fallido'
  | 'vencido'
  | 'descartado'

/** Lo que la API necesita de vuelta en `print:result`. */
export interface DatosParaLaApi {
  orderId: string
  ticketType: string
  cashBoxId?: string
  /** En cuál salió: el panel lo dice en el aviso («No salió la comanda en «Barra»»). */
  printerId?: string
  printerName?: string
}

export interface DatosDelTicket {
  id: string
  tipo: string
  preventa?: boolean
  /** Con `ELECTRONIC`: `"01"` factura, `"03"` boleta. */
  tipoDoc?: string
  /** Lo que reconoce una persona: «Pedido 0128», «Mesa 6». */
  referencia?: string
  detalle?: string
  negocio?: string
  api?: DatosParaLaApi
}

export interface TiemposDelTrabajo {
  codificarMs: number
  esperaMs: number
  imprimirMs: number
  totalMs: number
}

interface Ticket extends DatosDelTicket {
  estado: EstadoDeTicket
  recibido: number
  terminado?: number
  intentos: number
  error?: string
  codificarMs?: number
  reimpresionDe?: string
  /** ESC/POS ya dibujado, en base64: una reimpresión sale idéntica. */
  bytes?: string
}

/** Lo que ve la ventana: sin los bytes, que no le sirven. */
export type ResumenDeTicket = Omit<Ticket, 'bytes' | 'api' | 'codificarMs'> & {
  sePuedeReimprimir: boolean
}

export interface OpcionesDeCola {
  imprimir: (bytes: Uint8Array) => Promise<void>
  /** Sin archivo la cola vive solo en memoria (tests). */
  archivo?: string
  /**
   * Colas de impresoras que ya no están en este equipo. Lo suyo pasa a esta: un
   * ticket en la impresora equivocada se ve; uno que no sale, no.
   */
  heredaDe?: string[]
  /** Pasado este tiempo un ticket en espera ya no sale solo. */
  vencimientoMs?: number
  /** Espera antes de cada reintento; la última se repite. */
  esperasMs?: number[]
  log?: (nivel: 'debug' | 'info' | 'warn' | 'error', mensaje: string) => void
}

/**
 * Media hora: alcanza para cambiar el papel o reiniciar la impresora, y evita que
 * al encenderla por la tarde salgan de golpe las comandas del almuerzo.
 */
export const VENCIMIENTO_MS = 30 * 60 * 1000
const ESPERAS_MS = [2_000, 5_000, 10_000, 20_000, 30_000]

/**
 * El historial lleva datos de clientes (nombre, dirección, documento), así que se
 * guarda lo justo para reimprimir en el día y no más.
 */
const RETENCION_MS = 24 * 60 * 60 * 1000
const MAXIMO_TERMINADOS = 100

const ESTADOS_ABIERTOS: ReadonlySet<EstadoDeTicket> = new Set(['en_espera', 'imprimiendo'])

export class ColaDeImpresion extends EventEmitter {
  private tickets: Ticket[] = []
  private pruebas: Array<() => Promise<void>> = []
  private girando: Promise<void> | null = null
  private detenida = false
  private fallosSeguidos = 0
  private noAntesDe = 0
  private despertador: NodeJS.Timeout | null = null
  private readonly vencimientoMs: number
  private readonly esperasMs: number[]

  constructor(private readonly opciones: OpcionesDeCola) {
    super()
    this.vencimientoMs = opciones.vencimientoMs ?? VENCIMIENTO_MS
    this.esperasMs = opciones.esperasMs ?? ESPERAS_MS
    this.cargar()
  }

  /** Empieza a imprimir lo que quedó pendiente de la vez anterior. */
  iniciar(): void {
    this.girar()
  }

  // ─── Entrada ────────────────────────────────────────────────────────────────

  conoce(id: string): boolean {
    return this.tickets.some((t) => t.id === id)
  }

  agregar(datos: DatosDelTicket, bytes: Uint8Array, codificarMs = 0): boolean {
    if (this.conoce(datos.id)) return false
    this.tickets.push({
      ...datos,
      estado: 'en_espera',
      recibido: Date.now(),
      intentos: 0,
      codificarMs,
      bytes: Buffer.from(bytes).toString('base64'),
    })
    this.guardar()
    this.girar()
    return true
  }

  /** Un ticket que no se pudo ni dibujar: queda a la vista, sin ocupar la impresora. */
  agregarFallido(datos: DatosDelTicket, error: string): boolean {
    if (this.conoce(datos.id)) return false
    const ahora = Date.now()
    const ticket: Ticket = { ...datos, estado: 'fallido', recibido: ahora, terminado: ahora, intentos: 0, error }
    this.tickets.push(ticket)
    this.guardar()
    this.emit('terminado', { ...ticket })
    return true
  }

  /**
   * Prueba de impresora: pasa delante de lo que está en espera y no se reintenta.
   * Quien la pide está mirando la impresora y necesita la respuesta ahora.
   */
  imprimirPrueba(bytes: Uint8Array): Promise<void> {
    if (this.detenida) return Promise.reject(new Error('El agente se está reiniciando.'))
    return new Promise<void>((resolve, reject) => {
      this.pruebas.push(async () => {
        try {
          await this.opciones.imprimir(bytes)
          this.impresoraFunciona()
          resolve()
        } catch (err) {
          this.emit('impresora', { ok: false, error: mensajeDe(err) })
          reject(err)
        }
      })
      this.girar()
    })
  }

  // ─── Acciones de la persona ─────────────────────────────────────────────────

  reintentarAhora(): void {
    this.noAntesDe = 0
    this.girar()
  }

  /** Vuelve a imprimir un ticket ya cerrado. El original queda como estaba. */
  reimprimir(id: string): boolean {
    const original = this.tickets.find((t) => t.id === id)
    if (!original?.bytes || ESTADOS_ABIERTOS.has(original.estado)) return false

    const pudoSalir = original.estado === 'impreso' || original.estado === 'por_confirmar'
    const bytes = Buffer.from(original.bytes, 'base64')
    const { api: _api, terminado: _terminado, error: _error, ...resto } = original
    this.tickets.push({
      ...resto,
      id: randomUUID(),
      reimpresionDe: original.id,
      estado: 'en_espera',
      recibido: Date.now(),
      intentos: 0,
      codificarMs: 0,
      // Solo la comanda se marca: es donde una copia sin aviso se cocina dos
      // veces. Se guarda sin marcar dos veces si se reimprime una reimpresión.
      bytes: (original.tipo === 'KITCHEN' && pudoSalir && !original.reimpresionDe
        ? Buffer.concat([MARCA_DE_REIMPRESION, bytes])
        : bytes
      ).toString('base64'),
    })
    // Ya se decidió qué hacer con él: deja de pedir atención.
    if (original.estado !== 'impreso') this.cerrar(original, 'descartado')
    this.guardar()
    this.reintentarAhora()
    return true
  }

  /** «Sí, el papel salió». */
  confirmarQueSalio(id: string): boolean {
    const t = this.tickets.find((x) => x.id === id && x.estado === 'por_confirmar')
    if (!t) return false
    this.cerrar(t, 'impreso')
    this.guardar()
    return true
  }

  descartar(id: string): boolean {
    const t = this.tickets.find((x) => x.id === id)
    if (!t || t.estado === 'imprimiendo' || t.estado === 'impreso' || t.estado === 'descartado') return false
    const estabaEnEspera = t.estado === 'en_espera'
    this.cerrar(t, 'descartado')
    this.guardar()
    if (estabaEnEspera) this.emit('terminado', { ...t, error: 'Descartado en el equipo del local' })
    return true
  }

  // ─── Lectura ────────────────────────────────────────────────────────────────

  resumen(): ResumenDeTicket[] {
    return this.tickets
      .map(({ bytes, api: _api, codificarMs: _c, ...t }) => ({
        ...t,
        sePuedeReimprimir: Boolean(bytes) && !ESTADOS_ABIERTOS.has(t.estado),
      }))
      .reverse()
  }

  get enEspera(): number {
    return this.tickets.filter((t) => ESTADOS_ABIERTOS.has(t.estado)).length
  }

  // ─── Parada ─────────────────────────────────────────────────────────────────

  /**
   * Deja de tomar tickets y espera al que está en la impresora. Hay que esperarlo
   * antes de cerrar la impresora o de abrir otra cola sobre el mismo archivo: si
   * no, un ticket que salió bien quedaría «por confirmar».
   */
  async detener(maximoMs = 25_000): Promise<void> {
    this.detenida = true
    if (this.despertador) clearTimeout(this.despertador)
    this.despertador = null
    const enCurso = this.girando
    if (!enCurso) return
    let limite: NodeJS.Timeout | undefined
    await Promise.race([
      enCurso,
      new Promise<void>((r) => {
        limite = setTimeout(r, maximoMs)
      }),
    ])
    if (limite) clearTimeout(limite)
  }

  // ─── Motor ──────────────────────────────────────────────────────────────────

  private girar(): void {
    if (this.girando || this.detenida) return
    this.girando = this.vuelta()
      .catch((err) => this.log('error', `La cola se detuvo por un error inesperado: ${mensajeDe(err)}`))
      .finally(() => {
        this.girando = null
        // Algo pudo entrar entre que la vuelta decidió parar y esta línea.
        if (!this.detenida && (this.pruebas.length > 0 || (this.siguiente() && Date.now() >= this.noAntesDe))) {
          this.girar()
        }
      })
  }

  private siguiente(): Ticket | undefined {
    return this.tickets.find((t) => t.estado === 'en_espera')
  }

  private async vuelta(): Promise<void> {
    while (!this.detenida) {
      const prueba = this.pruebas.shift()
      if (prueba) {
        await prueba()
        continue
      }

      this.vencerLosViejos()
      const ticket = this.siguiente()
      if (!ticket) return

      const falta = this.noAntesDe - Date.now()
      if (falta > 0) {
        this.despertarEn(falta)
        return
      }
      await this.imprimirUno(ticket)
    }
  }

  private async imprimirUno(ticket: Ticket): Promise<void> {
    ticket.estado = 'imprimiendo'
    ticket.intentos += 1
    // En disco ANTES de mandar: si se va la luz ahora, al volver no se repite.
    this.guardar()

    const inicio = Date.now()
    try {
      await this.opciones.imprimir(new Uint8Array(Buffer.from(ticket.bytes ?? '', 'base64')))
    } catch (err) {
      const mensaje = mensajeDe(err)
      ticket.error = mensaje
      this.emit('impresora', { ok: false, error: mensaje })

      if (seguroQueNoSalio(err)) {
        ticket.estado = 'en_espera'
        const espera = this.esperasMs[Math.min(this.fallosSeguidos, this.esperasMs.length - 1)] ?? 30_000
        this.fallosSeguidos += 1
        this.noAntesDe = Date.now() + espera
        this.log('warn', `Job ${ticket.id} en espera (intento ${ticket.intentos}): ${mensaje}`)
        this.guardar()
        return
      }

      this.log('error', `Job ${ticket.id} por confirmar: ${mensaje}`)
      this.terminar(ticket, 'por_confirmar', inicio)
      return
    }

    ticket.error = undefined
    this.impresoraFunciona()
    this.terminar(ticket, 'impreso', inicio)
  }

  private terminar(ticket: Ticket, estado: EstadoDeTicket, inicioDeImpresion: number): void {
    const fin = Date.now()
    this.cerrar(ticket, estado)
    this.guardar()
    const codificarMs = ticket.codificarMs ?? 0
    const tiempos: TiemposDelTrabajo = {
      codificarMs,
      esperaMs: Math.max(0, inicioDeImpresion - ticket.recibido),
      imprimirMs: Math.max(0, fin - inicioDeImpresion),
      totalMs: Math.max(0, fin - ticket.recibido) + codificarMs,
    }
    this.emit('terminado', { ...ticket }, tiempos)
  }

  private cerrar(ticket: Ticket, estado: EstadoDeTicket): void {
    ticket.estado = estado
    ticket.terminado = Date.now()
  }

  private impresoraFunciona(): void {
    this.fallosSeguidos = 0
    this.noAntesDe = 0
    this.emit('impresora', { ok: true })
  }

  private vencerLosViejos(): void {
    const limite = Date.now() - this.vencimientoMs
    const vencidos = this.tickets.filter((t) => t.estado === 'en_espera' && t.recibido < limite)
    if (vencidos.length === 0) return
    for (const t of vencidos) {
      this.cerrar(t, 'vencido')
      this.log('warn', `Job ${t.id} venció sin imprimirse`)
    }
    this.guardar()
    for (const t of vencidos) {
      this.emit('terminado', { ...t, error: t.error ?? 'Pasó demasiado tiempo sin poder imprimirse' })
    }
  }

  private despertarEn(ms: number): void {
    if (this.despertador) clearTimeout(this.despertador)
    this.despertador = setTimeout(() => {
      this.despertador = null
      this.girar()
    }, ms)
  }

  // ─── Disco ──────────────────────────────────────────────────────────────────

  private cargar(): void {
    const { archivo } = this.opciones
    if (!archivo) return
    const heredadas = (this.opciones.heredaDe ?? []).filter((a) => fs.existsSync(a))
    if (heredadas.length === 0 && !fs.existsSync(archivo)) return

    this.tickets = this.leer(archivo)
    for (const heredada of heredadas) {
      this.tickets.push(...this.leer(heredada).filter((t) => !this.conoce(t.id)))
    }
    if (heredadas.length > 0) this.tickets.sort((a, b) => a.recibido - b.recibido)

    for (const t of this.tickets) {
      if (t.estado !== 'imprimiendo') continue
      this.cerrar(t, 'por_confirmar')
      t.error = 'El equipo se apagó mientras se imprimía'
    }
    this.vencerLosViejos()
    // La otra se borra solo cuando lo suyo ya está escrito aquí.
    if (this.guardar()) for (const heredada of heredadas) fs.rmSync(heredada, { force: true })
  }

  private leer(archivo: string): Ticket[] {
    if (!fs.existsSync(archivo)) return []
    try {
      const datos = JSON.parse(fs.readFileSync(archivo, 'utf8')) as { tickets?: unknown }
      if (!Array.isArray(datos.tickets)) throw new Error('sin lista de tickets')
      return (datos.tickets as Ticket[]).filter(
        (t) => t && typeof t.id === 'string' && typeof t.recibido === 'number',
      )
    } catch (err) {
      // Se aparta en vez de borrarla, por si hay que rescatar algo. Arrancar sin
      // historial es mucho mejor que no arrancar.
      this.log('error', `La cola guardada no se pudo leer: ${mensajeDe(err)}`)
      try {
        fs.renameSync(archivo, `${archivo}.danada`)
      } catch {
        // Da igual: el próximo guardado la reemplaza.
      }
      return []
    }
  }

  private purgar(): void {
    const limite = Date.now() - RETENCION_MS
    const abiertos = (t: Ticket) => ESTADOS_ABIERTOS.has(t.estado)
    let sobran = this.tickets.filter((t) => !abiertos(t)).length - MAXIMO_TERMINADOS
    this.tickets = this.tickets.filter((t) => {
      if (abiertos(t)) return true
      if (sobran > 0) {
        sobran -= 1
        return false
      }
      return t.recibido >= limite
    })
  }

  /** ¿Quedó escrito en disco? */
  private guardar(): boolean {
    this.purgar()
    const { archivo } = this.opciones
    let escrito = false
    if (archivo) {
      try {
        escribirEntero(archivo, JSON.stringify({ version: 1, tickets: this.tickets }))
        escrito = true
      } catch (err) {
        // Disco lleno o antivirus: se pierde la red de seguridad, no la impresión.
        this.log('error', `No se pudo guardar la cola: ${mensajeDe(err)}`)
      }
    }
    this.emit('cambio')
    return escrito
  }

  private log(nivel: 'debug' | 'info' | 'warn' | 'error', mensaje: string): void {
    this.opciones.log?.(nivel, mensaje)
  }
}

/** Escribe a un temporal y lo renombra: el archivo bueno nunca queda a medias. */
function escribirEntero(archivo: string, contenido: string): void {
  fs.mkdirSync(path.dirname(archivo), { recursive: true })
  const temporal = `${archivo}.tmp`
  const fd = fs.openSync(temporal, 'w', 0o600)
  try {
    fs.writeFileSync(fd, contenido, 'utf8')
    // Sin esto, tras un corte de luz el archivo puede existir y estar vacío.
    fs.fsyncSync(fd)
  } finally {
    fs.closeSync(fd)
  }
  fs.renameSync(temporal, archivo)
}

/** `ESC @`, centrado, negrita, «** REIMPRESION **». Sin tildes: aún no hay página de códigos. */
const MARCA_DE_REIMPRESION = Buffer.concat([
  Buffer.from([0x1b, 0x40, 0x1b, 0x61, 0x01, 0x1b, 0x45, 0x01]),
  Buffer.from('** REIMPRESION **\n', 'latin1'),
  Buffer.from([0x1b, 0x45, 0x00, 0x1b, 0x61, 0x00]),
])
