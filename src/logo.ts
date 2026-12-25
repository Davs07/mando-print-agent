/**
 * El logo del ticket: se baja de la dirección que manda la API, se convierte a
 * lo que imprime una térmica y se guarda mientras el agente está abierto.
 *
 * Nunca frena una venta: si no llega en unos segundos, el ticket sale sin logo.
 */
import { logoDesdeRgba, urlDelLogoParaTicket, type ImagenDeLogo } from './vendor/printing'

/** Píxeles RGBA de un PNG o JPG. Lo pone Electron (`nativeImage`); la consola no tiene. */
export type DecodificarImagen = (
  bytes: Uint8Array,
) => { rgba: ArrayLike<number>; ancho: number; alto: number } | null

const ESPERA_MS = 3000
/** Tras un fallo no se reintenta en cada ticket: cada intento lo haría esperar. */
const REINTENTO_MS = 5 * 60_000
const MAXIMO_BYTES = 5 * 1024 * 1024

export class Logos {
  private readonly guardados = new Map<string, { logo: ImagenDeLogo | null; hasta: number }>()
  private readonly enCamino = new Map<string, Promise<ImagenDeLogo | null>>()

  constructor(
    private readonly decodificar: DecodificarImagen | undefined,
    private readonly avisar: (mensaje: string) => void = () => undefined,
  ) {}

  async obtener(url: string | null | undefined): Promise<ImagenDeLogo | null> {
    const direccion = urlDelLogoParaTicket(url)
    if (!direccion || !this.decodificar) return null
    const guardado = this.guardados.get(direccion)
    if (guardado && guardado.hasta > Date.now()) return guardado.logo

    let carga = this.enCamino.get(direccion)
    if (!carga) {
      carga = this.bajar(direccion).finally(() => this.enCamino.delete(direccion))
      this.enCamino.set(direccion, carga)
    }
    return carga
  }

  private async bajar(direccion: string): Promise<ImagenDeLogo | null> {
    try {
      const r = await fetch(direccion, { signal: AbortSignal.timeout(ESPERA_MS) })
      if (!r.ok) throw new Error(`respondió ${r.status}`)
      const bytes = new Uint8Array(await r.arrayBuffer())
      if (bytes.length > MAXIMO_BYTES) throw new Error('pesa demasiado')
      const imagen = this.decodificar!(bytes)
      if (!imagen) throw new Error('no es un PNG ni un JPG')
      const logo = logoDesdeRgba(imagen.rgba, imagen.ancho, imagen.alto)
      this.guardados.set(direccion, { logo, hasta: Infinity })
      return logo
    } catch (err) {
      this.avisar(`No se pudo preparar el logo (${err instanceof Error ? err.message : String(err)}): los tickets salen sin él`)
      this.guardados.set(direccion, { logo: null, hasta: Date.now() + REINTENTO_MS })
      return null
    }
  }
}

/**
 * Lo que da `nativeImage.toBitmap()` —azul, verde, rojo y con el color ya
 * multiplicado por la transparencia— como RGBA normal.
 */
export function rgbaDesdeBgraPremultiplicado(bgra: Uint8Array): Uint8Array {
  const rgba = new Uint8Array(bgra.length)
  for (let i = 0; i < bgra.length; i += 4) {
    const a = bgra[i + 3]!
    const color = (v: number) => (a === 0 ? 0 : Math.min(255, Math.round((v * 255) / a)))
    rgba[i] = color(bgra[i + 2]!)
    rgba[i + 1] = color(bgra[i + 1]!)
    rgba[i + 2] = color(bgra[i]!)
    rgba[i + 3] = a
  }
  return rgba
}
