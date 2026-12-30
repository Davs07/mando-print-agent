/**
 * El logo del negocio, llevado a lo que una térmica puede imprimir: puntos
 * negros o nada.
 *
 * Es puro y no baja ni decodifica nada: eso depende de quién imprime (el panel
 * tiene `canvas`; el agente, Electron) y entra ya como píxeles RGBA. Lo que se
 * decide aquí es lo que tiene que salir igual por todos los caminos: recorte,
 * fondo, contraste, tamaño y trama.
 */

/** Un logo en grises, ya recortado: 0 negro, 255 blanco. */
export interface ImagenDeLogo {
  ancho: number;
  alto: number;
  gris: Uint8Array;
}

/** Lo que pide `.image()` del encoder. */
export interface TramaDeLogo {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export type TamanoDeLogo = "small" | "medium" | "large";

/**
 * La caja en la que entra el logo, en puntos (8 por mm). El alto manda en los
 * logos cuadrados: a tamaño mediano son unos 21 mm de lado, que se reconoce sin
 * gastar medio palmo de papel en cada venta.
 */
export const CAJA_DEL_LOGO: Record<TamanoDeLogo, { ancho: number; alto: number }> = {
  small: { ancho: 176, alto: 112 },
  medium: { ancho: 264, alto: 168 },
  large: { ancho: 368, alto: 240 },
};

/** Con los datos al lado, el logo deja sitio al texto. */
export const CAJA_AL_COSTADO: Record<TamanoDeLogo, { ancho: number; alto: number }> = {
  small: { ancho: 128, alto: 104 },
  medium: { ancho: 168, alto: 144 },
  large: { ancho: 208, alto: 184 },
};

/** Más grande que la caja mayor no aporta nada y pesa. */
const LADO_GUARDADO = 384;
/** Por encima de esto un píxel es papel. */
const CASI_BLANCO = 240;

/**
 * Pide la foto de perfil ya pequeña y en PNG. Se guarda tal como la subió el
 * negocio (varios MB, a veces WebP, que Electron no decodifica). Solo Cloudinary
 * sabe hacerlo; otra dirección se usa como está.
 */
export function urlDelLogoParaTicket(url: string | null | undefined): string | null {
  const limpia = String(url ?? "").trim();
  if (!/^https:\/\//i.test(limpia)) return null;
  return limpia.replace(
    /^(https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)/i,
    `$1c_limit,w_${LADO_GUARDADO},h_${LADO_GUARDADO},f_png/`,
  );
}

/**
 * De píxeles RGBA a un logo imprimible, o `null` si no hay nada que imprimir.
 *
 * La foto de perfil casi nunca es un logo suelto sobre blanco. Medido con el de
 * BLAO —un grano oscuro sobre marrón—: en grises tal cual, el papel salía con un
 * cuadrado punteado que se comía el grano. Por eso el fondo se quita:
 *
 * - blanco o transparente: se respetan los tonos del logo, estirados hasta negro;
 * - de un color parejo (también negro): sale la silueta de lo que se aparta de él;
 * - una foto, sin fondo que reconocer: en grises, como es;
 * - blanco sobre transparente: su silueta, que en grises sería papel en blanco.
 *
 * Al final se recorta el aire de alrededor.
 */
export function logoDesdeRgba(
  rgba: ArrayLike<number>,
  ancho: number,
  alto: number,
): ImagenDeLogo | null {
  const n = ancho * alto;
  if (!Number.isInteger(ancho) || !Number.isInteger(alto) || n <= 0 || rgba.length < n * 4) return null;

  // Compuesto sobre papel blanco.
  const rgb = new Uint8Array(n * 3);
  const gris = new Uint8Array(n);
  let masOscuro = 255;
  let hayTransparencia = false;
  for (let i = 0; i < n; i++) {
    const a = rgba[i * 4 + 3]! / 255;
    if (a < 0.5) hayTransparencia = true;
    for (let k = 0; k < 3; k++) rgb[i * 3 + k] = Math.round(rgba[i * 4 + k]! * a + 255 * (1 - a));
    const v = Math.round(0.299 * rgb[i * 3]! + 0.587 * rgb[i * 3 + 1]! + 0.114 * rgb[i * 3 + 2]!);
    gris[i] = v;
    if (v < masOscuro) masOscuro = v;
  }

  if (masOscuro > CASI_BLANCO && hayTransparencia) {
    for (let i = 0; i < n; i++) gris[i] = 255 - rgba[i * 4 + 3]!;
  } else {
    const fondo = colorDelFondo(rgb, ancho, alto);
    if (fondo && Math.min(...fondo) < 225) siluetaSobre(fondo, rgb, gris);
  }

  const caja = cajaConTinta(gris, ancho, alto);
  if (!caja) return null;
  const recortado = escalar({ ancho, alto, gris }, caja, LADO_GUARDADO, LADO_GUARDADO, false);
  contrastar(recortado.gris);
  return recortado;
}

type Rgb = [number, number, number];

/** El color del marco exterior si es parejo (admite un degradado suave); si no, `null`. */
function colorDelFondo(rgb: Uint8Array, ancho: number, alto: number): Rgb | null {
  const marco: number[] = [];
  for (let x = 0; x < ancho; x++) marco.push(x, (alto - 1) * ancho + x);
  for (let y = 0; y < alto; y++) marco.push(y * ancho, y * ancho + ancho - 1);
  const color: number[] = [];
  for (let k = 0; k < 3; k++) {
    const canal = marco.map((i) => rgb[i * 3 + k]!).sort((a, b) => a - b);
    const en = (parte: number) => canal[Math.floor((canal.length - 1) * parte)]!;
    if (en(0.9) - en(0.1) > 70) return null;
    color.push(en(0.5));
  }
  return color as Rgb;
}

/** Desde aquí todo es «otro color»: más diferencia no lo hace más logo. */
const DISTANCIA_TOPE = 120;

/**
 * Negro lo que se aparta del fondo, blanco lo que se le parece. El corte lo pone
 * la propia imagen (Otsu): un degradado o una marca de agua no son el logo.
 */
function siluetaSobre(fondo: Rgb, rgb: Uint8Array, gris: Uint8Array): void {
  const n = gris.length;
  const distancia = new Uint8Array(n);
  const cuenta = new Array<number>(DISTANCIA_TOPE + 1).fill(0);
  for (let i = 0; i < n; i++) {
    let d = 0;
    for (let k = 0; k < 3; k++) d = Math.max(d, Math.abs(rgb[i * 3 + k]! - fondo[k]!));
    distancia[i] = Math.min(DISTANCIA_TOPE, d);
    cuenta[distancia[i]!]!++;
  }
  const corte = Math.max(16, corteDeOtsu(cuenta, n));
  for (let i = 0; i < n; i++) {
    // Doce niveles de transición: el borde suavizado no se vuelve una escalera.
    const v = 255 * (1 - (distancia[i]! - corte) / 12);
    gris[i] = Math.max(0, Math.min(255, Math.round(v)));
  }
}

function corteDeOtsu(cuenta: number[], total: number): number {
  let suma = 0;
  cuenta.forEach((c, i) => (suma += c * i));
  let debajo = 0;
  let sumaDebajo = 0;
  let mejor = -1;
  let desde = 0;
  let hasta = 0;
  for (let i = 0; i < cuenta.length - 1; i++) {
    debajo += cuenta[i]!;
    sumaDebajo += cuenta[i]! * i;
    const encima = total - debajo;
    if (debajo === 0 || encima === 0) continue;
    const separacion = debajo * encima * (sumaDebajo / debajo - (suma - sumaDebajo) / encima) ** 2;
    // Entre dos grupos separados todos los cortes valen igual: se toma el del medio.
    if (separacion > mejor * (1 + 1e-9)) {
      mejor = separacion;
      desde = i;
    }
    if (separacion >= mejor * (1 - 1e-9)) hasta = i;
  }
  return Math.round((desde + hasta) / 2);
}

interface Caja {
  x: number;
  y: number;
  ancho: number;
  alto: number;
}

function cajaConTinta(gris: Uint8Array, ancho: number, alto: number): Caja | null {
  let x0 = ancho;
  let y0 = alto;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < alto; y++) {
    for (let x = 0; x < ancho; x++) {
      if (gris[y * ancho + x]! > CASI_BLANCO) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, ancho: x1 - x0 + 1, alto: y1 - y0 + 1 };
}

/** Promedia el área de origen de cada punto: al reducir no se pierden trazos finos. */
function escalar(
  img: ImagenDeLogo,
  caja: Caja,
  maxAncho: number,
  maxAlto: number,
  agrandar: boolean,
): ImagenDeLogo {
  let f = Math.min(maxAncho / caja.ancho, maxAlto / caja.alto);
  if (!agrandar) f = Math.min(1, f);
  const ancho = Math.max(1, Math.min(maxAncho, Math.round(caja.ancho * f)));
  const alto = Math.max(1, Math.min(maxAlto, Math.round(caja.alto * f)));
  const gris = new Uint8Array(ancho * alto);
  const px = caja.ancho / ancho;
  const py = caja.alto / alto;
  for (let y = 0; y < alto; y++) {
    const sy0 = Math.floor(y * py);
    const sy1 = Math.min(caja.alto, Math.max(sy0 + 1, Math.ceil((y + 1) * py)));
    for (let x = 0; x < ancho; x++) {
      const sx0 = Math.floor(x * px);
      const sx1 = Math.min(caja.ancho, Math.max(sx0 + 1, Math.ceil((x + 1) * px)));
      let suma = 0;
      for (let sy = sy0; sy < sy1; sy++) {
        for (let sx = sx0; sx < sx1; sx++) {
          suma += img.gris[(caja.y + sy) * img.ancho + caja.x + sx]!;
        }
      }
      gris[y * ancho + x] = Math.round(suma / ((sy1 - sy0) * (sx1 - sx0)));
    }
  }
  return { ancho, alto, gris };
}

/** Lleva a negro el 2 % más oscuro y estira lo demás. Cambia el arreglo. */
function contrastar(gris: Uint8Array): void {
  const cuenta = new Array<number>(256).fill(0);
  for (const v of gris) cuenta[v]!++;
  const tope = Math.max(1, gris.length * 0.02);
  let negro = 0;
  for (let suma = 0; negro < 255; negro++) {
    suma += cuenta[negro]!;
    if (suma >= tope) break;
  }
  const rango = 255 - negro;
  if (negro === 0 || rango < 16) return;
  for (let i = 0; i < gris.length; i++) {
    gris[i] = Math.max(0, Math.round(((gris[i]! - negro) * 255) / rango));
  }
}

const multiploDe8 = (n: number) => Math.ceil(n / 8) * 8;

/**
 * El logo a su tamaño y en blanco y negro (Floyd–Steinberg), con el ancho y el
 * alto en múltiplos de 8, que es lo que exige la impresora. Lo casi blanco y lo
 * casi negro no llevan trama: un fondo salpicado de puntos parece suciedad.
 */
export function tramaDelLogo(logo: ImagenDeLogo, tamano: TamanoDeLogo, cajas = CAJA_DEL_LOGO): TramaDeLogo {
  const caja = cajas[tamano] ?? cajas.medium;
  const img = escalar(
    logo,
    { x: 0, y: 0, ancho: logo.ancho, alto: logo.alto },
    caja.ancho,
    caja.alto,
    true,
  );
  const width = multiploDe8(img.ancho);
  const height = multiploDe8(img.alto);
  const margen = Math.floor((width - img.ancho) / 2);

  const v = Float32Array.from(img.gris, (g) => (g > 225 ? 255 : g < 40 ? 0 : g));
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  for (let y = 0; y < img.alto; y++) {
    for (let x = 0; x < img.ancho; x++) {
      const i = y * img.ancho + x;
      const viejo = v[i]!;
      const nuevo = viejo < 128 ? 0 : 255;
      const error = viejo - nuevo;
      if (error !== 0) {
        if (x + 1 < img.ancho) v[i + 1]! += (error * 7) / 16;
        if (y + 1 < img.alto) {
          if (x > 0) v[i + img.ancho - 1]! += (error * 3) / 16;
          v[i + img.ancho]! += (error * 5) / 16;
          if (x + 1 < img.ancho) v[i + img.ancho + 1]! += error / 16;
        }
      }
      if (nuevo === 0) {
        const d = (y * width + margen + x) * 4;
        data[d] = data[d + 1] = data[d + 2] = 0;
      }
    }
  }
  return { data, width, height };
}
