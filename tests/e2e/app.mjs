/**
 * La app de verdad, de recién instalada a imprimir, con un Mando y una impresora
 * de mentira. No toca ninguna impresora real.
 *
 *   npm run electron:build && node tests/e2e/app.mjs
 *   node tests/e2e/app.mjs "release/win-unpacked/Mando Print Agent.exe"   (empaquetada)
 *
 * Con CAPTURAS=<carpeta> guarda una imagen de cada pantalla.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { dormir, impresoraFalsa, lanzar, mandoFalso, marcador, RAIZ, rutaDeWindows, TOKEN, trabajo, ventana } from './comun.mjs'

const empaquetada = process.argv[2] ? path.resolve(process.argv[2]) : null
const exe = empaquetada ?? createRequire(path.join(RAIZ, 'package.json'))('electron')
const datos = fs.mkdtempSync(path.join(os.tmpdir(), 'mando-e2e-'))
const env = empaquetada ? path.join(datos, '.env') : path.join(RAIZ, '.env')
if (fs.existsSync(env)) throw new Error(`Ya hay un ${env}: no lo piso`)

const m = marcador()
const mando = await mandoFalso()
const PUERTO = 39100
const DEPURACION = 39222
const imp = impresoraFalsa(PUERTO)
await imp.encender()
fs.writeFileSync(env, `MANDO_BACKEND_URL=${mando.url}\n`)

let app
let v
async function abrir() {
  app = lanzar(exe, [...(empaquetada ? [] : [RAIZ]), `--user-data-dir=${empaquetada ? rutaDeWindows(datos) : datos}`, `--remote-debugging-port=${DEPURACION}`])
  v = await ventana(DEPURACION, m.fallar)
}
const ve = (t, que = `se ve «${t}»`) => m.hasta(async () => (await v.texto()).includes(t), que)

async function foto(nombre) {
  const carpeta = process.env.CAPTURAS
  if (!carpeta) return
  fs.mkdirSync(carpeta, { recursive: true })
  for (const tema of ['light', 'dark', 'light']) {
    await v.mandar('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: tema }] })
    await dormir(600)
    const { result } = await v.mandar('Page.captureScreenshot', { format: 'png' })
    fs.writeFileSync(path.join(carpeta, `${nombre}-${tema}.png`), Buffer.from(result.data, 'base64'))
  }
}

try {
  console.log('1. Primeros pasos')
  await abrir()
  await ve('Conecta esta PC con tu negocio')
  await foto('1-codigo')
  await v.clic('Continuar')
  await ve('Pega el código para continuar')
  await v.escribir('input[type=password]', TOKEN)
  await v.clic('Continuar')
  await ve('Elige tu impresora')
  await foto('2-impresora')
  await v.clic('Red o WiFi')
  await dormir(100)
  await v.escribir('input[placeholder="192.168.1.100"]', '')
  await v.clic('Guardar y continuar')
  await ve('Escribe la dirección IP')
  await v.escribir('input[placeholder="192.168.1.100"]', '127.0.0.1')
  await v.escribir('input[inputmode=numeric]', String(PUERTO))
  await v.clic('Guardar y continuar')
  await ve('Imprime una prueba')
  await imp.apagar()
  await v.clic('Imprimir prueba')
  await ve('La impresora no responde en la red', 'con la impresora apagada, la prueba dice qué hacer')
  await imp.encender()
  await v.clic('Imprimir prueba')
  await ve('¿Salió el papel?')
  m.ok(imp.papel.length === 1 && imp.papel[0].includes('Prueba de impresion'), 'salió un papel de prueba')
  await foto('3-prueba')
  await v.clic('Sí, terminar')
  await ve('Lista para imprimir')

  console.log('2. Pedidos')
  imp.papel = []
  mando.mandar(trabajo('a', 'KITCHEN', '0127'))
  mando.mandar(trabajo('b', 'RECEIPT', '0127'))
  mando.mandar(trabajo('a', 'KITCHEN', '0127'))
  await m.hasta(() => imp.papel.length === 2, 'salen dos papeles')
  await dormir(300)
  m.ok(imp.papel.length === 2, 'el envío repetido no sale otra vez')

  console.log('3. Impresora apagada')
  imp.papel = []
  await imp.apagar()
  mando.mandar(trabajo('c', 'KITCHEN', '0128'))
  mando.mandar(trabajo('d', 'RECEIPT', '0128', { preventa: true }))
  await ve('2 tickets esperan')
  await foto('4-falla')
  m.ok(!mando.resultados.some((r) => r.jobId === 'c'), 'mientras espera no se anuncia como fallido')

  await imp.encender()
  imp.conPapel = false
  await v.clic('Reintentar ahora')
  await ve('La impresora no tiene papel', 'encendida pero sin papel, lo dice y no imprime')
  m.ok(imp.papel.length === 0, 'los tickets siguen esperando')
  await foto('4-sin-papel')
  await imp.apagar()
  imp.conPapel = true

  console.log('4. Se corta la luz y vuelve')
  v.soltar()
  app.kill()
  await dormir(1200)
  await imp.encender()
  await abrir()
  await m.hasta(() => imp.papel.length === 2, 'los dos que esperaban salen solos')
  await dormir(500)
  m.ok(imp.papel.length === 2 && imp.papel[0].includes('0128'), 'son esos y salen una vez')
  await m.hasta(
    () => mando.resultados.filter((r) => r.success && ['c', 'd'].includes(r.jobId)).length === 2,
    'Mando recibe los dos resultados',
  )
  await ve('Lista para imprimir')

  console.log('5. Reimprimir y decidir')
  imp.papel = []
  await v.js(`document.querySelector('[aria-label="Reimprimir Comanda Pedido 0128"]').click()`)
  await m.hasta(() => imp.papel.length === 1, 'sale la copia')
  m.ok(imp.papel[0]?.includes('** REIMPRESION **'), 'la comanda repetida va marcada')
  mando.mandar(trabajo('e', 'NO_EXISTE', '0129'))
  await ve('Necesitan que decidas (1)')
  await foto('5-principal')
  await v.clic('Descartar')
  await m.hasta(async () => !(await v.texto()).includes('Necesitan que decidas'), 'al descartarlo deja de avisar')

  console.log('6. Configuración')
  await v.clic('Configuración')
  await ve('Ancho del papel')
  await foto('6-configuracion')
  m.ok(!(await v.js('window.api.leerConfig().then(JSON.stringify)')).includes(TOKEN), 'el código no llega a la ventana')
  await v.escribir('input[type=password]', 'mpag_malo')
  await v.clic('Guardar cambios')
  await ve('Mando no aceptó el código')
  await v.clic('Cambiar el código')
  await dormir(300)
  await v.escribir('input[type=password]', TOKEN)
  await v.clic('Guardar cambios')
  await ve('Lista para imprimir')

  console.log('7. Ventana cerrada')
  imp.papel = []
  await v.js('window.close()').catch(() => {})
  await dormir(1000)
  mando.mandar(trabajo('f', 'KITCHEN', '0130'))
  await m.hasta(() => imp.papel.length === 1, 'sigue imprimiendo')
} catch (err) {
  console.log('ERROR', err)
  m.fallar()
} finally {
  app?.kill()
  fs.rmSync(env, { force: true })
  mando.cerrar()
  await Promise.race([imp.apagar(), dormir(500)])
  console.log(m.fallos ? `\n${m.fallos} FALLOS` : '\nTODO BIEN')
  process.exit(m.fallos ? 1 : 0)
}
