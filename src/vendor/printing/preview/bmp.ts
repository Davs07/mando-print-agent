/**
 * Los puntos de una imagen de la impresora como `data:` de un BMP de un bit.
 *
 * BMP y no PNG porque no necesita comprimir ni sumas de control: son 62 bytes de
 * cabecera y las filas tal cual. Sin `btoa` ni `Buffer`: esto lo usan el panel,
 * el agente y los tests.
 */
export function bmpDePuntos(img: { ancho: number; alto: number; puntos: Uint8Array }): string {
  const porFila = Math.ceil(img.ancho / 8);
  const conRelleno = Math.ceil(porFila / 4) * 4;
  const datos = conRelleno * img.alto;
  const b = new Uint8Array(62 + datos);
  const v = new DataView(b.buffer);
  b[0] = 0x42;
  b[1] = 0x4d;
  v.setUint32(2, b.length, true);
  v.setUint32(10, 62, true);
  v.setUint32(14, 40, true);
  v.setInt32(18, img.ancho, true);
  v.setInt32(22, img.alto, true);
  v.setUint16(26, 1, true);
  v.setUint16(28, 1, true);
  v.setUint32(34, datos, true);
  v.setUint32(46, 2, true);
  // Paleta: 0 = blanco, 1 = negro, como los manda la impresora.
  v.setUint32(54, 0x00ffffff, true);
  v.setUint32(58, 0, true);
  // Las filas de un BMP van de abajo arriba.
  for (let y = 0; y < img.alto; y++) {
    b.set(
      img.puntos.subarray(y * porFila, (y + 1) * porFila),
      62 + (img.alto - 1 - y) * conRelleno,
    );
  }
  return `data:image/bmp;base64,${base64(b)}`;
}

const LETRAS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function base64(b: Uint8Array): string {
  let s = "";
  for (let i = 0; i < b.length; i += 3) {
    const n = (b[i]! << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0);
    s += LETRAS[(n >> 18) & 63]! + LETRAS[(n >> 12) & 63]!;
    s += i + 1 < b.length ? LETRAS[(n >> 6) & 63]! : "=";
    s += i + 2 < b.length ? LETRAS[n & 63]! : "=";
  }
  return s;
}
