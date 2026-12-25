import { EventEmitter } from 'events'
import { io, Socket } from 'socket.io-client'
import {
  encodeReceiptTicket,
  encodeKitchenTicket,
  encodeCashCloseTicket,
  encodeElectronicTicket,
  encodeTestTicket,
} from './escpos'
import { ColaDeImpresion } from './cola'
import type { DatosDelTicket, DatosParaLaApi, TiemposDelTrabajo } from './cola'
import { mensajeDe } from './errores-impresion'
import { numeroFiscal } from './vendor/printing/fiscal'
import type { PrintAgentConfig, LogLevel } from './config'
import type { Printer } from './printer'
import pkg from '../package.json'

/**
 * Version del agente tal como la declara `package.json`: es el mismo dato que
 * usa electron-builder para nombrar el instalador y `app.getVersion()` para la
 * ventana, asi que la API ve lo mismo que ve el usuario.
 */
export const VERSION_AGENTE: string = pkg.version

/**
 * Lo que este agente sabe imprimir ademas de comandas y comprobantes.
 *
 * POR QUE SE DECLARA: la API solo manda precuentas, cierres de caja y boletas o
 * facturas electronicas a quien lo diga. Un agente viejo que recibiera una precuenta la imprimiria como
 * comprobante, sin el aviso de que no es un comprobante de pago. Agregar una
 * capacidad aqui sin implementarla en `handlePrintJob` seria mentirle a la API.
 */
export const CAPACIDADES_AGENTE = ['PREVENTA', 'CASH_CLOSE', 'ELECTRONICO'] as const

// ─── Tipos espejados del backend ──────────────────────────────────────────────

interface PrintBranding {
  businessName: string
  businessAddress: string
  businessPhone: string
  businessDocument: string
  businessLogoUrl: string
  receiptPrimaryColor: string
  receiptShowLogo: boolean
  receiptShowCustomerName: boolean
  receiptShowItemNotes: boolean
  receiptShowOrderNotes: boolean
  receiptHeaderText: string
  receiptFooterText: string
  kitchenShowLogo: boolean
  kitchenShowCustomerName: boolean
  kitchenShowTableName: boolean
  kitchenShowItemNotes: boolean
  kitchenHeaderText: string
  kitchenFooterText: string
}

interface PrintJobPayload {
  jobId: string
  businessId: string
  agentId: string
  /** Vacio (`""`) en un `CASH_CLOSE`: no hay pedido, hay una caja. */
  orderId: string
  /**
   * `string` a proposito y no la union cerrada: lo que llega por el socket no lo
   * controla este agente, y un tipo que no conoce debe rechazarse, no caer en la
   * rama por defecto.
   */
  ticketType: 'RECEIPT' | 'KITCHEN' | 'CASH_CLOSE' | 'ELECTRONIC' | (string & {})
  paperWidth: '58mm' | '80mm'
  /** `{}` en un `CASH_CLOSE`. */
  order: Record<string, unknown>
  /** Solo con `RECEIPT`: sale la precuenta, no el comprobante. */
  preventa?: boolean
  /** Solo con `CASH_CLOSE`, con la forma de `CashCloseData`. */
  cashClose?: Record<string, unknown>
  cashBoxId?: string
  /**
   * Solo con `ELECTRONIC`: los datos de la boleta o factura emitida, con la
   * forma de `DatosFiscales` (`order` trae el pedido, igual que en `RECEIPT`).
   */
  fiscal?: Record<string, unknown>
  branding: PrintBranding
  timestamp: string
}

interface PrintJobResultPayload {
  jobId: string
  orderId?: string
  ticketType?: string
  cashBoxId?: string
  success: boolean
  error?: string
  /** Dónde se fue el tiempo. La API lo escribe en su log para diagnosticar. */
  tiempos?: TiemposDelTrabajo
}

export interface OpcionesDelAgente {
  /** Dónde se guarda la cola. Sin él, un reinicio pierde lo que esperaba. */
  archivoDeCola?: string
}

/** Cada cuánto se mira si la impresora sigue ahí cuando no hay nada que imprimir. */
const REVISION_DE_IMPRESORA_MS = 60_000
/** Cuánto se espera a que Mando conteste antes de darlo por conectado igual. */
const ESPERA_DE_VALIDACION_MS = 8_000
const RECONEXION_MINIMA_MS = 5_000
const RECONEXION_MAXIMA_MS = 60_000

// ─── Implementación del agente ────────────────────────────────────────────────

export class PrintAgent extends EventEmitter {
  private socket: Socket | null = null
  private heartbeatTimer: NodeJS.Timeout | null = null
  private readonly logLevelIndex: number
  /**
   * La térmica es un recurso de a uno: la cola imprime en orden de llegada,
   * guarda en disco lo que falta y reintenta lo que seguro no salió.
   */
  readonly cola: ColaDeImpresion
  private revision: NodeJS.Timeout | null = null
  private reconexion: NodeJS.Timeout | null = null
  private validacion: NodeJS.Timeout | null = null
  private rechazosSeguidos = 0
  private detenido = false
  private impresoraFallando = false

  private static readonly LOG_LEVELS: LogLevel[] = ['debug', 'info', 'warn', 'error']

  constructor(
    private readonly config: PrintAgentConfig,
    private readonly printer: Printer,
    opciones: OpcionesDelAgente = {},
  ) {
    super()
    this.logLevelIndex = PrintAgent.LOG_LEVELS.indexOf(config.logLevel)
    this.cola = new ColaDeImpresion({
      archivo: opciones.archivoDeCola,
      imprimir: (bytes) => this.printer.print(bytes),
      log: (nivel, mensaje) => this.log(nivel, mensaje),
    })
    this.cola.on('impresora', (e: { ok: boolean; error?: string }) => {
      this.impresoraFallando = !e.ok
      this.emit('impresora', e)
    })
    this.cola.on('cambio', () => this.emit('cola'))
    this.cola.on('terminado', (ticket, tiempos) => this.informar(ticket, tiempos))
  }

  connect(): void {
    this.cola.iniciar()
    void this.revisarImpresora()
    this.revision = setInterval(() => {
      // Una impresora de red solo se consulta si venía fallando: muchas atienden
      // una sola conexión a la vez y puede estar usándola otro equipo.
      if (this.config.printerType !== 'network' || this.impresoraFallando) void this.revisarImpresora()
    }, REVISION_DE_IMPRESORA_MS)

    const url = this.config.backendUrl
    this.log('info', `Conectando a ${url}/print-agent ...`)
    this.emit('status', { status: 'connecting', message: `Conectando a ${url}` })

    this.socket = io(`${url}/print-agent`, {
      /**
       * EL TOKEN VA EN `auth`, NO EN `query`.
       *
       * El gateway del backend (print-agent.gateway.ts, extractToken) solo mira
       * `handshake.auth.token` y la cabecera `Authorization: Bearer`. Nunca lee
       * `handshake.query`, asi que mandarlo ahi hacia que extractToken
       * devolviera null, el gateway lanzara UnauthorizedException y cortara con
       * `client.disconnect(true)`.
       *
       * El sintoma engañaba: el socket SI conectaba y el servidor lo echaba
       * medio segundo despues, asi que la app mostraba "Desconectado" en gris
       * (evento disconnect) en vez de "Error" en rojo (connect_error). Parecia
       * un problema de red o de firewall, y era de autenticacion.
       */
      auth: {
        token: this.config.token,
        version: VERSION_AGENTE,
        capacidades: [...CAPACIDADES_AGENTE],
      },
      transports: ['websocket'],
      reconnection: true,
      reconnectionDelay: 2000,
      reconnectionDelayMax: 30_000,
      reconnectionAttempts: Infinity,
    })

    this.socket.on('connect', () => {
      this.log('info', `Conectado. Socket ID: ${this.socket!.id}`)
      this.startHeartbeat()
      this.esperarValidacion()
    })

    this.socket.on('disconnect', (reason) => {
      this.log('warn', `Desconectado: ${reason}`)
      this.stopHeartbeat()
      this.dejarDeValidar()
      if (this.detenido) return
      if (reason === 'io server disconnect') {
        this.reconectarTrasRechazo()
        return
      }
      this.emit('status', { status: 'disconnected', message: reason })
    })

    this.socket.on('connect_error', (err) => {
      this.log('error', `Error de conexión: ${err.message}`)
      this.emit('status', { status: 'error', message: err.message })
    })

    this.socket.on('reconnect_attempt', (attempt) => {
      this.log('info', `Reconectando (intento ${attempt})...`)
      this.emit('status', { status: 'connecting', message: `Reconectando (intento ${attempt})` })
    })

    this.socket.on('print:job', (payload: PrintJobPayload) => {
      this.handlePrintJob(payload).catch((err) => {
        this.log('error', `Error no capturado en handlePrintJob: ${err}`)
      })
    })
  }

  /**
   * Que el socket conecte no significa que Mando nos aceptara: la API valida el
   * código DESPUÉS y, si no le gusta, corta. Anunciar «conectado» al abrir el
   * socket hacía parpadear en verde un código equivocado. La señal de verdad es
   * que conteste un latido, que solo contesta a un agente ya validado.
   */
  private esperarValidacion(): void {
    this.dejarDeValidar()
    const socket = this.socket
    const limite = Date.now() + ESPERA_DE_VALIDACION_MS
    let listo = false
    const confirmar = () => {
      if (listo || socket !== this.socket || !socket?.connected) return
      listo = true
      this.dejarDeValidar()
      this.rechazosSeguidos = 0
      this.emit('status', { status: 'connected' })
    }
    const intentar = () => {
      if (listo || !socket?.connected) return
      if (Date.now() >= limite) return confirmar()
      socket.emit('agent:heartbeat', {}, confirmar)
      this.validacion = setTimeout(intentar, 1_000)
    }
    intentar()
  }

  private dejarDeValidar(): void {
    if (this.validacion) clearTimeout(this.validacion)
    this.validacion = null
  }

  /**
   * socket.io NO reconecta solo cuando es el servidor el que corta, y la API
   * corta ante cualquier error al validar el código: también si su base de datos
   * tropezó un segundo. Sin esto el local dejaba de imprimir hasta que alguien
   * reiniciara el agente a mano.
   */
  private reconectarTrasRechazo(): void {
    const espera = Math.min(RECONEXION_MINIMA_MS * 2 ** this.rechazosSeguidos, RECONEXION_MAXIMA_MS)
    this.rechazosSeguidos += 1
    this.emit('status', {
      status: 'rejected',
      message: 'Mando no aceptó el código de vinculación',
    })
    if (this.reconexion) clearTimeout(this.reconexion)
    this.reconexion = setTimeout(() => {
      this.reconexion = null
      this.socket?.connect()
    }, espera)
  }

  /**
   * Para del todo: deja de recibir y espera al ticket que está en la impresora.
   * Quien reinicie el agente tiene que esperar esto antes de crear otro.
   */
  async detener(maximoMs?: number): Promise<void> {
    this.disconnect()
    await this.cola.detener(maximoMs)
  }

  imprimirPrueba(): Promise<void> {
    return this.cola.imprimirPrueba(encodeTestTicket(this.config.paperWidth))
  }

  private async revisarImpresora(): Promise<void> {
    if (!this.printer.comprobar) return
    try {
      await this.printer.comprobar()
      if (this.detenido) return
      this.impresoraFallando = false
      this.emit('impresora', { ok: true })
      if (this.cola.enEspera > 0) this.cola.reintentarAhora()
    } catch (err) {
      if (this.detenido) return
      this.impresoraFallando = true
      this.emit('impresora', { ok: false, error: mensajeDe(err) })
    }
  }

  disconnect(): void {
    this.detenido = true
    this.stopHeartbeat()
    this.dejarDeValidar()
    if (this.revision) clearInterval(this.revision)
    if (this.reconexion) clearTimeout(this.reconexion)
    this.revision = null
    this.reconexion = null
    this.socket?.disconnect()
    this.socket = null
    this.log('info', 'Desconectado del servidor.')
  }

  // ─── Heartbeat ──────────────────────────────────────────────────────────────

  private startHeartbeat(): void {
    this.stopHeartbeat()
    this.heartbeatTimer = setInterval(() => {
      if (!this.socket?.connected) return
      this.socket.emit('agent:heartbeat', {}, (response: unknown) => {
        this.log('debug', `Heartbeat ack: ${JSON.stringify(response)}`)
      })
    }, this.config.heartbeatIntervalMs)
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer)
      this.heartbeatTimer = null
    }
  }

  // ─── Impresión ──────────────────────────────────────────────────────────────

  private async handlePrintJob(payload: PrintJobPayload): Promise<void> {
    if (!payload || typeof payload.jobId !== 'string' || !payload.jobId) {
      this.log('error', 'Llegó un trabajo sin identificador: se ignora')
      return
    }
    const { jobId, ticketType, paperWidth, order, branding, orderId, preventa, cashClose, cashBoxId, fiscal } = payload
    // Cada envío lleva un id propio, así que un id repetido es el mismo envío
    // llegando dos veces, nunca alguien que quiere otra copia.
    if (this.cola.conoce(jobId)) {
      this.log('warn', `Job ${jobId} repetido: ya estaba en la cola`)
      return
    }
    this.log(
      'info',
      `Job recibido: ${jobId} | tipo: ${ticketType}${preventa ? ' (precuenta)' : ''} | papel: ${paperWidth}`,
    )
    this.emit('job', {
      jobId,
      orderId,
      ticketType,
      timestamp: payload.timestamp,
      ...(preventa ? { preventa: true } : {}),
      ...(cashBoxId ? { cashBoxId } : {}),
      // Solo el tipo de documento, para que la interfaz diga «Boleta» o «Factura»
      // sin cargar con el comprobante entero (cliente, importes) hasta la ventana.
      ...(ticketType === 'ELECTRONIC' && fiscal && typeof fiscal === 'object'
        ? { fiscal: { tipoDoc: String(fiscal.tipoDoc ?? '') } }
        : {}),
    })

    const datos: DatosDelTicket = {
      id: jobId,
      tipo: String(ticketType),
      ...(preventa ? { preventa: true } : {}),
      ...(ticketType === 'ELECTRONIC' ? { tipoDoc: String(fiscal?.tipoDoc ?? '') } : {}),
      ...describirParaPersonas(payload),
      negocio: branding?.businessName || undefined,
      api: { orderId, ticketType, ...(cashBoxId ? { cashBoxId } : {}) },
    }

    const inicio = Date.now()
    let bytes: Uint8Array
    try {
      const effectivePaperWidth = paperWidth ?? this.config.paperWidth
      switch (ticketType) {
        case 'RECEIPT':
          bytes = encodeReceiptTicket(order, effectivePaperWidth, branding, { preventa })
          break
        case 'KITCHEN':
          bytes = encodeKitchenTicket(order, effectivePaperWidth, branding)
          break
        case 'CASH_CLOSE':
          if (!cashClose || typeof cashClose !== 'object') {
            throw new Error('El cierre de caja llego sin datos (cashClose)')
          }
          bytes = encodeCashCloseTicket(cashClose, effectivePaperWidth, branding)
          break
        case 'ELECTRONIC':
          bytes = encodeElectronicTicket(order, fiscal, effectivePaperWidth, branding)
          break
        default:
          // Nunca caer en la comanda: imprimir en cocina un documento que el
          // agente no entiende es peor que no imprimir, y la API ve el error.
          throw new Error(`Tipo de ticket desconocido: ${String(ticketType)}`)
      }
    } catch (err) {
      this.cola.agregarFallido(datos, mensajeDe(err))
      return
    }

    this.cola.agregar(datos, bytes, Date.now() - inicio)
  }

  /**
   * Le cuenta a la API cómo terminó el trabajo. Solo el final: mientras espera a
   * la impresora no se manda nada, porque un «falló» seguido de un «salió» haría
   * creer que hay que imprimirlo por otro lado.
   */
  private informar(
    ticket: { id: string; estado: string; error?: string; api?: DatosParaLaApi; reimpresionDe?: string },
    tiempos?: TiemposDelTrabajo,
  ): void {
    const { id: jobId, api } = ticket
    const success = ticket.estado === 'impreso'
    const error = success ? undefined : (ticket.error ?? 'No se imprimió')
    // Los tiempos por separado: cuando «tarda», lo primero que hay que saber es si
    // fue el agente, la espera por otro ticket o la impresora.
    if (success) {
      this.log(
        'info',
        `Job ${jobId} impreso correctamente${
          tiempos ? ` (codificar ${tiempos.codificarMs} ms · espera ${tiempos.esperaMs} ms · imprimir ${tiempos.imprimirMs} ms)` : ''
        }`,
      )
    } else {
      this.log('error', `Job ${jobId} falló: ${error}`)
    }

    this.emit('result', { jobId, success, ...(error ? { error } : {}) })
    // Una reimpresión local no es un trabajo de la API: no lo conoce.
    if (!api) return
    const result: PrintJobResultPayload = {
      jobId,
      ...api,
      success,
      ...(error ? { error } : {}),
      ...(success && tiempos ? { tiempos } : {}),
    }
    this.socket?.emit('print:result', result)
  }

  // ─── Logger ─────────────────────────────────────────────────────────────────

  private log(level: LogLevel, message: string): void {
    const idx = PrintAgent.LOG_LEVELS.indexOf(level)
    if (idx < this.logLevelIndex) return

    const ts = new Date().toISOString()
    const prefix: Record<LogLevel, string> = {
      debug: '[DEBUG]',
      info: '[INFO ]',
      warn: '[WARN ]',
      error: '[ERROR]',
    }
    // eslint-disable-next-line no-console
    console.log(`${ts} ${prefix[level]} ${message}`)
  }
}

/** Lo que alguien en el local reconoce de un vistazo, en vez de un id interno. */
function describirParaPersonas(p: PrintJobPayload): { referencia?: string; detalle?: string } {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const o = (p.order ?? {}) as any
  if (p.ticketType === 'CASH_CLOSE') {
    const caja = p.cashClose?.cashBoxName
    return caja ? { referencia: String(caja) } : {}
  }
  const mesa = o.table?.name || (o.table?.number ? `Mesa ${o.table.number}` : '')
  const cliente = o.customerName || o.customer?.name || ''
  const serie = p.fiscal ? numeroFiscal(p.fiscal.serie as string, p.fiscal.correlativo as string) : ''
  const codigo = o.code ? `Pedido ${o.code}` : ''
  return {
    referencia: serie || codigo || undefined,
    detalle: mesa || (o.serviceType === 'DOMICILIO' ? 'Delivery' : '') || cliente || undefined,
  }
}
