/**
 * Un fallo al imprimir, con lo único que importa para decidir qué hacer después:
 * ¿pudo haber salido el papel?
 *
 * - `noSalio: true`  → a la impresora no le llegó nada (apagada, sin red, nombre
 *   mal escrito). Reintentar es seguro.
 * - `noSalio: false` → los bytes ya iban en camino. Quizá salió, entero o a
 *   medias. Reintentar solo podría duplicar una comanda, que en cocina significa
 *   preparar dos veces el mismo plato: decide una persona mirando el papel.
 */
export class ErrorDeImpresion extends Error {
  constructor(
    mensaje: string,
    readonly noSalio: boolean,
  ) {
    super(mensaje)
    this.name = 'ErrorDeImpresion'
  }
}

/** Un error sin clasificar cuenta como «quizá salió»: ante la duda, no se duplica. */
export function seguroQueNoSalio(err: unknown): boolean {
  return err instanceof ErrorDeImpresion && err.noSalio
}

export function mensajeDe(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}
