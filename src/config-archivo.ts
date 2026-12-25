import * as dotenv from 'dotenv'

/** Lo único que la ventana puede escribir en el `.env`. */
export const CLAVES_EDITABLES = [
  'MANDO_AGENT_TOKEN',
  'MANDO_BACKEND_URL',
  'PRINTER_TYPE',
  'PRINTER_HOST',
  'PRINTER_PORT',
  'SERIAL_PATH',
  'SERIAL_BAUD_RATE',
  'PRINTER_NAME',
  'PRINTER_FILE_PATH',
  'PAPER_WIDTH',
] as const

export type ClaveEditable = (typeof CLAVES_EDITABLES)[number]

/**
 * Entre comillas cuando hace falta. Sin ellas `dotenv` corta el valor en el
 * primer `#`: una impresora «EPSON #2» se guardaba como «EPSON» y no imprimía.
 */
function comoValor(valor: string): string {
  const limpio = valor.replace(/[\r\n]+/g, ' ').trim()
  if (/^[\w.:/@\\-]*$/.test(limpio)) return limpio
  for (const comilla of ["'", '`', '"']) {
    if (!limpio.includes(comilla)) return `${comilla}${limpio}${comilla}`
  }
  throw new Error(`No se puede guardar «${limpio}»: mezcla los tres tipos de comillas`)
}

/** Devuelve el `.env` con esos valores cambiados y todo lo demás —comentarios incluidos— igual. */
export function conValores(contenido: string, valores: Partial<Record<string, string>>): string {
  const permitidas = new Set<string>(CLAVES_EDITABLES)
  let resultado = contenido
  for (const [clave, valor] of Object.entries(valores)) {
    if (!permitidas.has(clave) || typeof valor !== 'string') continue
    const linea = `${clave}=${comoValor(valor)}`
    const existente = new RegExp(`^${clave}=.*$`, 'm')
    // Función y no texto: en un reemplazo de texto, `$&` y `$'` del valor se expanden.
    resultado = existente.test(resultado)
      ? resultado.replace(existente, () => linea)
      : `${resultado.trimEnd()}\n${linea}`
  }
  return resultado.trim() + '\n'
}

export function leerValores(contenido: string): Record<string, string> {
  return dotenv.parse(contenido)
}

/** El texto de ejemplo del token no es un token. */
export function hayToken(valores: Record<string, string>): boolean {
  const token = (valores.MANDO_AGENT_TOKEN ?? '').trim()
  return token.length > 0 && !/x{10,}/.test(token)
}
