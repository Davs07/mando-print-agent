import type { EstadoDeLaApp, ImpresoraEnPantalla, TicketEnPantalla } from '../electron/ipc-types'
import { explicarFallo } from '../src/explicar'

export type Tono = 'bien' | 'aviso' | 'mal' | 'neutro' | 'info'
export type Accion = 'prueba' | 'reintentar' | 'configurar'

export interface ResumenGeneral {
  tono: Tono
  titulo: string
  detalle: string
  /** Con `prueba`: en cuál. Sin ella, en todas. */
  accion?: { tipo: Accion; texto: string; impresoraId?: string }
  /** El error original, para soporte. */
  tecnico?: string
}

const contar = (n: number, uno: string, varios: string) => (n === 1 ? `1 ${uno}` : `${n} ${varios}`)

/**
 * Lo primero que se lee: ¿está imprimiendo, y si no, qué hago? Un problema a la
 * vez y en el orden en que hay que resolverlos.
 */
export function resumirEstado(e: EstadoDeLaApp): ResumenGeneral {
  const varias = e.impresoras.length > 1
  if (e.conexion.estado === 'error') {
    const { titulo, queHacer } = explicarFallo(e.conexion.detalle)
    return {
      tono: 'mal',
      titulo,
      detalle: queHacer,
      accion: { tipo: 'configurar', texto: 'Abrir configuración' },
      tecnico: e.conexion.detalle,
    }
  }
  if (e.conexion.estado === 'rechazado') {
    return {
      tono: 'mal',
      titulo: 'Mando no aceptó el código',
      detalle: 'Si no lo cambiaste, puede ser algo pasajero: seguimos probando. Si no se arregla, pega un código nuevo.',
      accion: { tipo: 'configurar', texto: 'Cambiar el código' },
    }
  }
  const falla = e.impresoras.find((i) => i.estado === 'falla')
  if (falla) {
    const { titulo, queHacer } = explicarFallo(falla.error)
    // El que se está reintentando también cuenta: si no, el aviso y el botón parpadean.
    const esperando = e.tickets.filter(
      (t) => (t.estado === 'en_espera' || t.estado === 'imprimiendo') && t.impresoraId === falla.id,
    ).length
    const otrasBien = varias && e.impresoras.every((i) => i === falla || i.estado !== 'falla')
    return {
      tono: 'mal',
      titulo: varias ? `${falla.nombre}: ${titulo.charAt(0).toLowerCase()}${titulo.slice(1)}` : titulo,
      detalle: [
        queHacer,
        esperando > 0 && `${contar(esperando, 'ticket espera y saldrá solo', 'tickets esperan y saldrán solos')}.`,
        otrasBien && (e.impresoras.length === 2 ? 'La otra sigue imprimiendo.' : 'Las otras siguen imprimiendo.'),
      ]
        .filter(Boolean)
        .join(' '),
      accion:
        esperando > 0
          ? { tipo: 'reintentar', texto: 'Reintentar ahora' }
          : { tipo: 'prueba', texto: 'Imprimir prueba', impresoraId: falla.id },
      tecnico: falla.error,
    }
  }
  if (e.conexion.estado === 'sin_conexion') {
    return {
      tono: 'aviso',
      titulo: 'Sin conexión con Mando',
      detalle: 'Revisa el internet de esta PC. Volvemos a conectar solos, pero mientras tanto los pedidos no llegan aquí.',
      tecnico: e.conexion.detalle,
    }
  }
  if (e.conexion.estado !== 'conectado') {
    return { tono: 'neutro', titulo: 'Conectando con Mando', detalle: 'Tarda unos segundos.' }
  }
  return {
    tono: 'bien',
    titulo: varias ? 'Listas para imprimir' : 'Lista para imprimir',
    detalle: 'Los pedidos salen solos. Puedes cerrar esta ventana: seguimos junto al reloj.',
    accion: { tipo: 'prueba', texto: varias ? 'Probar todas' : 'Imprimir prueba' },
  }
}

export function nombreDelTicket(t: Pick<TicketEnPantalla, 'tipo' | 'preventa' | 'tipoDoc'>): string {
  switch (t.tipo) {
    case 'RECEIPT':
      return t.preventa ? 'Precuenta' : 'Comprobante'
    case 'KITCHEN':
      return 'Comanda'
    case 'CASH_CLOSE':
      return 'Cierre de caja'
    case 'ELECTRONIC':
      // Catálogo 01 de SUNAT.
      return t.tipoDoc === '01' ? 'Factura' : t.tipoDoc === '03' ? 'Boleta' : 'Comprobante electrónico'
    default:
      return 'Documento desconocido'
  }
}

export const ETIQUETA_DE_ESTADO: Record<TicketEnPantalla['estado'], { texto: string; tono: Tono }> = {
  en_espera: { texto: 'En espera', tono: 'aviso' },
  imprimiendo: { texto: 'Imprimiendo', tono: 'info' },
  impreso: { texto: 'Impreso', tono: 'bien' },
  por_confirmar: { texto: 'Por confirmar', tono: 'aviso' },
  fallido: { texto: 'No se imprimió', tono: 'mal' },
  vencido: { texto: 'No salió a tiempo', tono: 'mal' },
  descartado: { texto: 'Descartado', tono: 'neutro' },
}

/** Los que necesitan que alguien decida. El resto se resuelve solo. */
export const pideDecision = (t: TicketEnPantalla): boolean =>
  t.estado === 'por_confirmar' || t.estado === 'vencido' || t.estado === 'fallido'

/** La conexión se busca en otro sitio y con otros nombres. */
export const enMac = globalThis.navigator?.userAgent.includes('Macintosh') ?? false

const TIPO: Record<string, string> = { windows: 'USB', network: 'Red', serial: enMac ? 'Puerto serie' : 'Puerto COM', file: 'Archivo' }

/** «USB · 80 mm» */
export const conexionDe = (i: ImpresoraEnPantalla): string =>
  [TIPO[i.tipo], i.papel.replace('mm', ' mm')].filter(Boolean).join(' · ')

export function hora(ms: number): string {
  return new Date(ms).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', hour12: false })
}
