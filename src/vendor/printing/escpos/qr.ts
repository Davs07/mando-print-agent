/**
 * El tamaño del QR de la boleta, calculado una sola vez para el encoder y la
 * vista previa.
 *
 * SUNAT exige corrección de errores «Q», negro, módulos de 0,19 mm o más, 1 mm en
 * blanco alrededor y 6 cm de lado como máximo (anexo 6, numeral 6.4, de la
 * R.S. 114-2019). Los 2 cm de mínimo son nuestros: por debajo, los lectores de
 * móvil fallan con el papel térmico, que emborrona. La impresora no entiende de
 * centímetros sino de «tamaño de módulo» (1 a 8 puntos por cuadradito, `GS ( k`
 * función 67), así que el tamaño en papel es `módulos × tamaño de módulo ÷ puntos
 * por mm`:
 *
 * - 203 dpi ≈ 8 puntos por mm (la térmica de 58 y 80 mm más común);
 * - el contenido típico de SUNAT, `RUC|tipo|serie|correlativo|IGV|total|fecha|`
 *   `tipoDoc|numDoc|`, son unos 60–74 bytes: versión 6 con corrección Q, o sea
 *   41 × 41 módulos;
 * - módulo 5 → 205 puntos = 25,6 mm; módulo 6 → 246 puntos = 30,7 mm. Se usa 6
 *   porque deja margen en una impresora de 180 dpi y sigue entrando en 58 mm
 *   (384 puntos útiles).
 *
 * La versión se ESTIMA por la capacidad en modo byte con corrección Q; la
 * impresora elige la suya, que con contenido de este tamaño coincide. Si no
 * coincidiera, el error es de una versión (4 módulos, ~3 mm).
 */

import type { PaperWidth } from "../types";

/** Puntos por milímetro de una térmica de 203 dpi. */
export const PUNTOS_POR_MM = 8;
/** La corrección que exige SUNAT. La usan el papel y el dibujo de la vista previa. */
export const CORRECCION_DE_QR = "Q" as const;
/** Lado mínimo del QR en papel, en milímetros. */
export const QR_MINIMO_MM = 20;
/** Módulo con el que sale por defecto (ver la cuenta de arriba). */
export const MODULO_DE_QR = 6;
/** Puntos imprimibles de cada papel (48 y 72 mm). */
const PUNTOS_UTILES: Record<PaperWidth, number> = { "58mm": 384, "80mm": 576 };

/** Capacidad en bytes (modo byte, corrección Q) de las versiones 1 a 21. */
const CAPACIDAD_Q = [
  11, 20, 32, 46, 60, 74, 86, 108, 130, 151,
  177, 203, 241, 258, 292, 322, 364, 394, 442, 482, 509,
];

/** Cuántos módulos de lado tiene el QR de este contenido (estimado). */
export function modulosDeQr(contenido: string): number {
  // El contenido se manda en ISO-8859-1: un carácter, un byte.
  const bytes = contenido.length;
  const idx = CAPACIDAD_Q.findIndex((c) => c >= bytes);
  const version = idx >= 0 ? idx + 1 : CAPACIDAD_Q.length;
  return 17 + 4 * version;
}

/**
 * El tamaño de módulo (1 a 8) para este contenido en este papel: 6 como norma,
 * más si el contenido es tan corto que 6 no llega a 2 cm, y menos solo si no
 * cabe de ancho. Un QR que se sale del papel no se imprime entero.
 */
export function tamanoDeModuloQr(contenido: string, paperWidth: PaperWidth): number {
  const modulos = modulosDeQr(contenido);
  const paraDosCm = Math.ceil((QR_MINIMO_MM * PUNTOS_POR_MM) / modulos);
  const quecabe = Math.floor(PUNTOS_UTILES[paperWidth] / modulos);
  return Math.max(1, Math.min(8, Math.max(MODULO_DE_QR, paraDosCm), quecabe));
}

/** Lado del QR en milímetros, para los tests y la vista previa. */
export function ladoDeQrEnMm(contenido: string, paperWidth: PaperWidth): number {
  return (modulosDeQr(contenido) * tamanoDeModuloQr(contenido, paperWidth)) / PUNTOS_POR_MM;
}
