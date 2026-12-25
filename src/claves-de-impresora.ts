/**
 * Con qué claves del `.env` se guarda cada impresora. Sin dependencias: lo usan
 * el agente y la ventana de configuración.
 */
export const PUESTO_PRINCIPAL = '1'
/** Más que esto no es un local, es una mala configuración. */
export const PUESTOS_DE_IMPRESORA = ['1', '2', '3', '4'] as const

export const DATOS_DE_IMPRESORA = [
  'LABEL',
  'TYPE',
  'HOST',
  'PORT',
  'NAME',
  'FILE_PATH',
  'SERIAL_PATH',
  'SERIAL_BAUD_RATE',
  'PAPER_WIDTH',
] as const
export type DatoDeImpresora = (typeof DATOS_DE_IMPRESORA)[number]

/**
 * La clave de un dato según el puesto. La principal conserva las de siempre
 * (`PRINTER_HOST`): un agente actualizado sigue con la configuración que tenía.
 * Las demás llevan su número (`PRINTER2_HOST`).
 */
export function claveDeImpresora(id: string, dato: DatoDeImpresora): string {
  if (id !== PUESTO_PRINCIPAL) return `PRINTER${id}_${dato}`
  const sinPrefijo: readonly string[] = ['SERIAL_PATH', 'SERIAL_BAUD_RATE', 'PAPER_WIDTH']
  return sinPrefijo.includes(dato) ? dato : `PRINTER_${dato}`
}

/** La principal siempre está; las demás, si tienen tipo. */
export function puestosEnUso(valores: Partial<Record<string, string>>): string[] {
  return PUESTOS_DE_IMPRESORA.filter(
    (id) => id === PUESTO_PRINCIPAL || Boolean(valores[claveDeImpresora(id, 'TYPE')]?.trim()),
  )
}

/** Cómo se llama en la ventana y en el panel. */
export function nombreDeImpresora(id: string, escrito: string | undefined): string {
  const nombre = (escrito ?? '').trim().slice(0, 40)
  return nombre || (id === PUESTO_PRINCIPAL ? 'Principal' : `Impresora ${id}`)
}
