/**
 * El logo a la izquierda y los datos del negocio a su derecha, como UNA imagen.
 *
 * Una térmica no escribe texto junto a una imagen rasterizada, y hacerlo por franjas
 * (`ESC *`) deja rayas blancas en muchas. Así que la cabecera se dibuja entera, con
 * letras del tamaño de las de la impresora, y sale por el mismo comando que el logo.
 */
import { ALTO_DE_LETRA, ANCHO_DE_LETRA, GLIFOS_EN_BASE64 } from "./fuente-12x24";
import type { TramaDeLogo } from "./logo";

export interface RenglonDeCabecera {
  texto: string;
  /** Multiplicadores de la plantilla (1 a 8), como en el resto del ticket. */
  ancho: number;
  alto: number;
  negrita: boolean;
}

/** Puntos entre el logo y el texto. */
const SEPARACION = 16;
const INTERLINEA = 2;
const BYTES_POR_LETRA = ALTO_DE_LETRA * 2;

/** Cuántas letras a cuerpo normal entran al lado de ese logo. */
export function columnasAlCostado(logo: TramaDeLogo, puntos: number): number {
  return Math.max(1, Math.floor((puntos - logo.width - SEPARACION) / ANCHO_DE_LETRA));
}

/** Base64 a bytes sin `atob` ni `Buffer`: esto corre en navegador, Node y Hermes. */
function descodificar(b64: string): Uint8Array {
  const ABC = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const salida = new Uint8Array(Math.floor((b64.replace(/=+$/, "").length * 3) / 4));
  let acumulado = 0;
  let bits = 0;
  let n = 0;
  for (const c of b64) {
    const v = ABC.indexOf(c);
    if (v < 0) continue;
    acumulado = ((acumulado << 6) | v) & 0xffffff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      salida[n++] = (acumulado >> bits) & 0xff;
    }
  }
  return salida;
}

let glifos: Uint8Array | null = null;

/** Lo que no está en la fuente (ASCII y Latin-1) y sí aparece en una dirección. */
const PARECIDOS: Record<string, string> = { "‘": "'", "’": "'", "“": '"', "”": '"', "–": "-", "—": "-", "•": "·" };

/** Dónde empieza el dibujo de una letra; la que no está sale como «?». */
function inicioDe(letra: string): number {
  const c = (PARECIDOS[letra] ?? letra).codePointAt(0)!;
  const i = c >= 32 && c <= 126 ? c - 32 : c >= 160 && c <= 255 ? 95 + c - 160 : "?".charCodeAt(0) - 32;
  return i * BYTES_POR_LETRA;
}

const multiploDe8 = (n: number) => Math.ceil(n / 8) * 8;

/** `puntos` es el ancho del papel: 576 en 80 mm, 384 en 58 mm. */
export function componerCabecera(logo: TramaDeLogo, renglones: readonly RenglonDeCabecera[], puntos: number): TramaDeLogo {
  glifos ??= descodificar(GLIFOS_EN_BASE64);
  const altoDe = (r: RenglonDeCabecera) => ALTO_DE_LETRA * r.alto + INTERLINEA;
  const altoDelTexto = renglones.reduce((suma, r) => suma + altoDe(r), 0);
  const width = multiploDe8(puntos);
  const height = multiploDe8(Math.max(logo.height, altoDelTexto));
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  const negro = (x: number, y: number) => {
    if (x >= width || y >= height) return;
    const d = (y * width + x) * 4;
    data[d] = data[d + 1] = data[d + 2] = 0;
  };

  const logoY = Math.floor((height - logo.height) / 2);
  for (let y = 0; y < logo.height; y++) {
    for (let x = 0; x < logo.width; x++) if (logo.data[(y * logo.width + x) * 4]! < 128) negro(x, logoY + y);
  }

  let y = Math.floor((height - altoDelTexto) / 2);
  for (const r of renglones) {
    let x = logo.width + SEPARACION;
    for (const letra of r.texto) {
      const desde = inicioDe(letra);
      for (let fila = 0; fila < ALTO_DE_LETRA; fila++) {
        const bits = (glifos[desde + fila * 2]! << 8) | glifos[desde + fila * 2 + 1]!;
        for (let col = 0; col < ANCHO_DE_LETRA; col++) {
          if (!(bits & (0x8000 >> col))) continue;
          for (let dy = 0; dy < r.alto; dy++) {
            for (let dx = 0; dx < r.ancho; dx++) {
              negro(x + col * r.ancho + dx, y + fila * r.alto + dy);
              // La negrita engorda el trazo un punto, como hace la impresora.
              if (r.negrita) negro(x + col * r.ancho + dx + 1, y + fila * r.alto + dy);
            }
          }
        }
      }
      x += ANCHO_DE_LETRA * r.ancho;
    }
    y += altoDe(r);
  }
  return { data, width, height };
}
