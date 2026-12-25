/**
 * Las dos actualizaciones que viven los locales, con instaladores de verdad:
 *  1. La publicada hoy → esta, instalando encima. Tiene que conservar la configuración.
 *  2. Esta → una posterior, sola, como lo hará en el futuro.
 *
 * Es lo único que no se puede arreglar a distancia: si la actualización automática
 * sale rota, hay que ir local por local.
 *
 *   node tests/e2e/actualizacion.mjs <setup publicado> <setup nuevo> <carpeta con la versión siguiente>
 *
 * ⚠️ Instala programas y escribe en `%APPDATA%`: solo corre en CI o en el contenedor.
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { dormir, lanzar, mandoFalso, marcador, rutaDeWindows, TOKEN, trabajo, ventana, WINE } from './comun.mjs'

if (!process.env.CI) throw new Error('Instala programas de verdad: solo en CI')
const [publicado, nuevo, siguiente] = process.argv.slice(2).map((p) => path.resolve(p))

const m = marcador()
const mando = await mandoFalso()
const { version } = JSON.parse(fs.readFileSync('package.json', 'utf8'))
const versionSiguiente = /^version: (.+)$/m.exec(fs.readFileSync(path.join(siguiente, 'latest.yml'), 'utf8'))[1].trim()

const usuario = WINE ? path.join(process.env.WINEPREFIX, 'drive_c', 'users', process.env.USER) : null
const LOCAL = usuario ? path.join(usuario, 'AppData', 'Local') : process.env.LOCALAPPDATA
const ROAMING = usuario ? path.join(usuario, 'AppData', 'Roaming') : process.env.APPDATA
const ejecutar = (exe, args, opciones) =>
  WINE ? execFileSync('wine', [exe, ...args], opciones) : execFileSync(exe, args, opciones)

const matar = () => {
  try {
    ejecutar('taskkill', ['/F', '/T', '/IM', 'Mando Print Agent.exe'], { stdio: 'ignore' })
  } catch {
    // no estaba abierta
  }
}
const instalar = (setup) => ejecutar(setup, ['/S'], { stdio: 'inherit', timeout: 180_000 })
const programas = path.join(LOCAL, 'Programs')
const exeInstalado = () => {
  for (const carpeta of fs.readdirSync(programas)) {
    const exe = path.join(programas, carpeta, 'Mando Print Agent.exe')
    if (fs.existsSync(exe)) return exe
  }
  throw new Error('No quedó instalada')
}

const papel = path.join(process.env.RUNNER_TEMP ?? '/tmp', 'papel.bin')
const salioEnPapel = (texto) => fs.existsSync(papel) && fs.readFileSync(papel, 'latin1').includes(texto)

try {
  console.log('1. De la versión publicada a esta')
  instalar(publicado)
  // La primera vez crea su carpeta: así se sabe cuál es sin suponerlo.
  const antes = new Set(fs.readdirSync(ROAMING))
  lanzar(exeInstalado(), [])
  let datos
  await m.hasta(() => {
    const creada = fs.readdirSync(ROAMING).find((c) => !antes.has(c) && /mando/i.test(c))
    datos = creada && path.join(ROAMING, creada)
    return Boolean(datos)
  }, 'la versión publicada arranca')
  await dormir(2000)
  matar()
  fs.writeFileSync(
    path.join(datos, '.env'),
    `MANDO_AGENT_TOKEN=${TOKEN}\nMANDO_BACKEND_URL=${mando.url}\nPRINTER_TYPE=file\nPRINTER_FILE_PATH=${rutaDeWindows(papel)}\nPAPER_WIDTH=58mm\n`,
  )
  const configuracion = fs.readFileSync(path.join(datos, '.env'), 'utf8')

  instalar(nuevo)
  const app = path.join(path.dirname(exeInstalado()), 'resources', 'app-update.yml')
  // Que busque la siguiente en este equipo y no en GitHub.
  const sirve = http.createServer((pet, res) => {
    const archivo = path.join(siguiente, path.basename(decodeURIComponent(new URL(pet.url, 'http://x').pathname)))
    if (!fs.existsSync(archivo)) return res.writeHead(404).end()
    const datosDelArchivo = fs.readFileSync(archivo)
    const rango = /^bytes=(\d+)-(\d+)$/.exec(pet.headers.range ?? '')
    if (!rango) return res.end(datosDelArchivo)
    const [desde, hastaByte] = [Number(rango[1]), Number(rango[2])]
    res
      .writeHead(206, { 'Content-Range': `bytes ${desde}-${hastaByte}/${datosDelArchivo.length}` })
      .end(datosDelArchivo.subarray(desde, hastaByte + 1))
  })
  await new Promise((r) => sirve.listen(0, '127.0.0.1', r))
  fs.writeFileSync(
    app,
    `provider: generic\nurl: http://127.0.0.1:${sirve.address().port}/\nupdaterCacheDirName: mando-print-agent-updater\n`,
  )

  lanzar(exeInstalado(), ['--remote-debugging-port=39223'])
  await m.hasta(() => mando.versiones.includes(version), `la ${version} se conecta con el código que ya estaba`, 40_000)
  m.ok(fs.readFileSync(path.join(datos, '.env'), 'utf8') === configuracion, 'la configuración quedó igual')
  mando.mandar(trabajo('tras-instalar', 'KITCHEN', '0201'))
  await m.hasta(() => salioEnPapel('0201'), 'imprime')

  console.log('2. De esta a la siguiente, sola')
  const v = await ventana(39223, m.fallar)
  await m.hasta(async () => (await v.texto()).includes(`${versionSiguiente} está lista`), 'la descarga y lo avisa', 90_000)
  await v.clic('Actualizar ahora')
  await m.hasta(() => mando.versiones.includes(versionSiguiente), `se instala, se abre y conecta la ${versionSiguiente}`, 120_000)
  mando.mandar(trabajo('tras-actualizar', 'KITCHEN', '0202'))
  await m.hasta(() => salioEnPapel('0202'), 'imprime después de actualizarse')
} catch (err) {
  console.log('ERROR', err)
  m.fallar()
} finally {
  matar()
  console.log(m.fallos ? `\n${m.fallos} FALLOS` : '\nTODO BIEN')
  process.exit(m.fallos ? 1 : 0)
}
