/** Un Mando y una impresora de red de mentira, y un mando a distancia para la ventana. */
import { createRequire } from 'node:module'
import http from 'node:http'
import net from 'node:net'
import { execFileSync, spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

export const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const { Server } = createRequire(path.join(RAIZ, 'package.json'))('socket.io')
export const TOKEN = 'mpag_bueno.123'

/** En Linux los .exe corren con Wine (ver Dockerfile) y ven el disco como `Z:`. */
export const WINE = process.platform === 'linux'
export const rutaDeWindows = (ruta) => (WINE ? `Z:${ruta.replaceAll('/', '\\')}` : ruta)
export const dormir = (ms) => new Promise((r) => setTimeout(r, ms))

export function marcador() {
  let fallos = 0
  const ok = (bien, que) => {
    console.log(`${bien ? '  ok   ' : '  MAL  '}${que}`)
    if (!bien) fallos += 1
  }
  const hasta = async (condicion, que, limite = 15_000) => {
    const fin = Date.now() + limite
    while (Date.now() < fin) {
      try {
        if (await condicion()) return ok(true, que)
      } catch {
        // todavía no
      }
      await dormir(100)
    }
    ok(false, que)
  }
  return { ok, hasta, get fallos() { return fallos }, fallar: () => (fallos += 1) }
}

/** Se comporta como `print-agent.gateway.ts`: valida después de conectar y corta con `disconnect(true)`. */
export async function mandoFalso() {
  const servidor = http.createServer()
  const io = new Server(servidor)
  const resultados = []
  const versiones = []
  const equipos = []
  io.of('/print-agent').on('connection', async (s) => {
    let validado = false
    s.on('agent:heartbeat', (_d, ack) => validado && ack?.({ success: true }))
    s.on('print:result', (r) => resultados.push(r))
    await dormir(30)
    if (s.handshake.auth.token !== TOKEN) return s.disconnect(true)
    versiones.push(s.handshake.auth.version)
    equipos.push(s.handshake.auth.impresoras)
    validado = true
  })
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r))
  return {
    url: `http://127.0.0.1:${servidor.address().port}`,
    resultados,
    versiones,
    equipos,
    mandar: (trabajo) => io.of('/print-agent').emit('print:job', trabajo),
    cerrar: () => io.close(),
  }
}

export function impresoraFalsa(puerto) {
  let servidor = null
  const imp = {
    papel: [],
    conPapel: true,
    encender: () =>
      new Promise((r) => {
        servidor = net.createServer((s) => {
          const trozos = []
          // Contesta el estado como una ticketera de verdad; eso no va al papel.
          s.on('data', (d) => {
            const queda = []
            const respuesta = []
            for (let i = 0; i < d.length; i++) {
              if (d[i] === 0x10 && d[i + 1] === 0x04) {
                respuesta.push(imp.conPapel ? 0x12 : { 1: 0x1a, 2: 0x32, 4: 0x72 }[d[i + 2]])
                i += 2
              } else if (d[i] === 0x1d && d[i + 1] === 0x72) {
                respuesta.push(0)
                i += 2
              } else queda.push(d[i])
            }
            if (queda.length) trozos.push(Buffer.from(queda))
            if (respuesta.length) s.write(Buffer.from(respuesta))
          })
          s.on('error', () => {})
          s.on('end', () => {
            s.end()
            const texto = Buffer.concat(trozos).toString('latin1')
            if (texto) imp.papel.push(texto)
          })
        })
        servidor.listen(puerto, '127.0.0.1', r)
      }),
    apagar: () => new Promise((r) => (servidor ? servidor.close(r) : r())),
  }
  return imp
}

export const trabajo = (jobId, ticketType, code, extra = {}) => ({
  jobId,
  orderId: `o-${code}`,
  ticketType,
  paperWidth: '80mm',
  timestamp: new Date().toISOString(),
  order: {
    id: 'o',
    code,
    createdAt: new Date().toISOString(),
    serviceType: 'EN_MESA',
    table: { name: 'Mesa 6' },
    total: 20,
    subtotal: 20,
    items: [{ quantity: 2, menuItem: { name: 'Ceviche mixto' }, unitPrice: 10, subtotal: 20, roundNumber: 1 }],
  },
  branding: { businessName: 'Negocio de prueba', receiptFooterText: 'Gracias' },
  ...extra,
})

/** Lanza la app sin heredar nada de Electron ni de una configuración real. */
export function lanzar(exe, args) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !/^(ELECTRON|MANDO_|PRINTER_)/.test(k)),
  )
  if (WINE && exe.endsWith('.exe')) {
    // Con la salida capturada, Electron no llega a arrancar bajo Wine. Y el proceso
    // que se lanza no es la app sino quien la abre: para cerrarla hay que cerrar Wine.
    const app = spawn('wine', [exe, ...args, '--no-sandbox', '--disable-gpu'], { env, stdio: 'ignore' })
    app.kill = () => {
      execFileSync('wineserver', ['-k'])
      return true
    }
    return app
  }
  const app = spawn(exe, args, { env, stdio: ['ignore', 'pipe', 'pipe'] })
  const registrar = (d) => process.env.VER_LOG && process.stdout.write(d)
  app.stdout.on('data', registrar)
  app.stderr.on('data', registrar)
  // De golpe, como un corte de luz. En Mac y Linux un cierre educado solo esconde
  // la ventana y la app sigue viva en la bandeja.
  const matar = app.kill.bind(app)
  app.kill = () => matar('SIGKILL')
  return app
}

/** Maneja la ventana por el protocolo de depuración de Chromium. */
export async function ventana(puerto, alFallar) {
  let ws
  for (let i = 0; !ws; i++) {
    if (i > 200) throw new Error('La ventana no abrió')
    try {
      const paginas = await (await fetch(`http://127.0.0.1:${puerto}/json`)).json()
      const pagina = paginas.find((p) => p.type === 'page')
      if (pagina) {
        const intento = new WebSocket(pagina.webSocketDebuggerUrl)
        await new Promise((r, j) => {
          intento.onopen = r
          intento.onerror = j
        })
        ws = intento
      }
    } catch {
      // todavía no escucha
    }
    if (!ws) await dormir(150)
  }
  let id = 0
  const pendientes = new Map()
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data)
    if (d.id) {
      pendientes.get(d.id)?.(d)
      pendientes.delete(d.id)
    } else if (d.method === 'Runtime.exceptionThrown') {
      console.log('  EXCEPCIÓN EN LA VENTANA', d.params.exceptionDetails.exception?.description)
      alFallar?.()
    }
  }
  const mandar = (method, params = {}) =>
    new Promise((r) => {
      pendientes.set(++id, r)
      ws.send(JSON.stringify({ id, method, params }))
    })
  await mandar('Runtime.enable')
  const js = async (expression) => {
    const { result } = await mandar('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description)
    return result.result.value
  }
  return {
    js,
    mandar,
    soltar: () => ws.close(),
    texto: () => js('document.body.innerText'),
    clic: (t) =>
      js(`(() => {
        const b = [...document.querySelectorAll('button,label')].find((b) => b.innerText.trim().startsWith(${JSON.stringify(t)}) && !b.disabled)
        if (!b) throw new Error('No hay un botón «' + ${JSON.stringify(t)} + '»')
        b.click()
      })()`),
    /** `cual`: con varias impresoras, el campo de cada una (0 es la principal). */
    escribir: (selector, valor, cual = 0) =>
      js(`(() => {
        const e = document.querySelectorAll(${JSON.stringify(selector)})[${cual}]
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, ${JSON.stringify(valor)})
        e.dispatchEvent(new Event('input', { bubbles: true }))
      })()`),
  }
}
