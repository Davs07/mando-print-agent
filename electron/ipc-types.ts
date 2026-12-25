// Tipos compartidos entre main, preload y renderer (sin dependencias Node.js)

export type EstadoDeConexion =
  | 'sin_configurar'
  | 'conectando'
  | 'conectado'
  | 'sin_conexion'
  | 'rechazado'
  /** La configuración no permite ni arrancar (falta la IP, tipo inválido…). */
  | 'error'

export interface TicketEnPantalla {
  id: string
  /** Puede llegar un tipo que esta versión no conoce: se muestra tal cual. */
  tipo: 'RECEIPT' | 'KITCHEN' | 'CASH_CLOSE' | 'ELECTRONIC' | (string & {})
  preventa?: boolean
  tipoDoc?: string
  referencia?: string
  detalle?: string
  negocio?: string
  estado: 'en_espera' | 'imprimiendo' | 'impreso' | 'por_confirmar' | 'fallido' | 'vencido' | 'descartado'
  /** Milisegundos desde 1970. */
  recibido: number
  intentos: number
  error?: string
  reimpresionDe?: string
  sePuedeReimprimir: boolean
  impresoraId: string
}

export interface ImpresoraEnPantalla {
  id: string
  /** El que le puso el local: «Caja», «Barra». */
  nombre: string
  /** «POS-80C», «192.168.1.50», «COM3». Vacío si no hay. */
  destino: string
  tipo: string
  papel: string
  estado: 'desconocido' | 'lista' | 'falla'
  error?: string
}

export type EstadoDeActualizacion =
  | { estado: 'ninguna' }
  | { estado: 'descargando'; version: string; porcentaje: number }
  | { estado: 'lista'; version: string }

/** Todo lo que la ventana necesita. Viaja entero en cada cambio: no hay nada que sincronizar. */
export interface EstadoDeLaApp {
  version: string
  conexion: { estado: EstadoDeConexion; detalle?: string }
  /** Con la principal primero. Siempre hay al menos una. */
  impresoras: ImpresoraEnPantalla[]
  tickets: TicketEnPantalla[]
  actualizacion: EstadoDeActualizacion
  iniciarConWindows: boolean
}

export type Valores = Record<string, string>
export type Respuesta = { ok: true } | { ok: false; error: string }

export interface ApiDelAgente {
  leerEstado(): Promise<EstadoDeLaApp>
  alCambiar(cb: (e: EstadoDeLaApp) => void): () => void
  /** Sin el código: la ventana solo necesita saber si ya hay uno. */
  leerConfig(): Promise<{ valores: Valores; hayCodigo: boolean }>
  /** Guarda y reinicia el agente. Un código vacío conserva el que había. */
  guardarConfig(valores: Valores): Promise<Respuesta>
  listarImpresoras(): Promise<string[]>
  /** En una, o en todas si no se dice cuál. */
  imprimirPrueba(id?: string): Promise<Respuesta>
  reintentar(): Promise<void>
  reimprimir(id: string): Promise<boolean>
  confirmar(id: string): Promise<boolean>
  descartar(id: string): Promise<boolean>
  ponerInicioConWindows(activo: boolean): Promise<void>
  instalarActualizacion(): Promise<void>
  abrirArchivoDeConfig(): Promise<void>
}
