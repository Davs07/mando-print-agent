import { useEffect, useRef, useState } from 'react'
import type { Valores } from '../../electron/ipc-types'
import { explicarFallo } from '../../src/explicar'
import CamposDeImpresora, { faltaEnImpresora, VALORES_INICIALES } from './CamposDeImpresora'
import { Aviso, Boton, Campo, CLASES_DE_CAMPO, Interruptor } from './piezas'

const PASOS = ['Código', 'Impresora', 'Prueba']

/** De recién instalado a un papel en la mano, en tres pasos. */
export default function PrimerosPasos({ alTerminar }: { alTerminar: () => void }) {
  const [paso, setPaso] = useState(0)
  const [codigo, setCodigo] = useState('')
  const [valores, setValores] = useState<Valores>(VALORES_INICIALES)
  const [error, setError] = useState<{ titulo: string; detalle?: string } | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [enviada, setEnviada] = useState(false)
  const [conWindows, setConWindows] = useState(true)
  const titulo = useRef<HTMLHeadingElement>(null)

  // Lo que ya hubiera guardado (una instalación a medias, un servidor de prueba) se respeta.
  useEffect(() => {
    void window.api.leerConfig().then(({ valores: previos }) => {
      const conAlgo = Object.entries(previos).filter(([, v]) => v.trim() !== '')
      setValores((antes) => ({ ...antes, ...Object.fromEntries(conAlgo) }))
    })
  }, [])

  // Al cambiar de paso, el lector de pantalla y el teclado empiezan por el título.
  useEffect(() => titulo.current?.focus(), [paso])

  const irA = (n: number) => {
    setError(null)
    setEnviada(false)
    setPaso(n)
  }

  async function guardarImpresora() {
    const falta = faltaEnImpresora(valores)
    if (falta) return setError({ titulo: falta })
    setOcupado(true)
    const r = await window.api.guardarConfig({ ...valores, MANDO_AGENT_TOKEN: codigo.trim() })
    setOcupado(false)
    if (!r.ok) return setError({ titulo: r.error })
    irA(2)
  }

  async function probar() {
    setError(null)
    setOcupado(true)
    const r = await window.api.imprimirPrueba()
    setOcupado(false)
    if (r.ok) return setEnviada(true)
    setEnviada(false)
    const e = explicarFallo(r.error)
    setError({ titulo: e.titulo, detalle: e.queHacer })
  }

  async function terminar() {
    await window.api.ponerInicioConWindows(conWindows)
    alTerminar()
  }

  return (
    <main className="mx-auto w-full max-w-xl px-6 py-8">
      <ol className="mb-8 flex gap-2" aria-label="Pasos">
        {PASOS.map((nombre, i) => (
          <li key={nombre} aria-current={i === paso ? 'step' : undefined} className="flex-1">
            <div className={`h-1 rounded-full ${i <= paso ? 'bg-marca' : 'bg-linea'}`} />
            <span className={`mt-1.5 block text-[13px] ${i === paso ? 'font-semibold' : 'text-secundario'}`}>
              {i + 1}. {nombre}
            </span>
          </li>
        ))}
      </ol>

      {paso === 0 && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (!codigo.trim()) return setError({ titulo: 'Pega el código para continuar.' })
            irA(1)
          }}
          className="space-y-5"
        >
          <header>
            <h1 ref={titulo} tabIndex={-1} className="text-2xl font-bold tracking-tight outline-none">
              Conecta esta PC con tu negocio
            </h1>
            <p className="mt-1 text-secundario">
              En Mando, entra a Ajustes, Dispositivos, y registra un agente de impresión. Copia el código que aparece.
            </p>
          </header>
          <Campo etiqueta="Código de vinculación" ayuda="Se muestra una sola vez. Si lo perdiste, crea otro en Mando.">
            <input
              type="password"
              autoFocus
              value={codigo}
              onChange={(e) => setCodigo(e.target.value)}
              placeholder="Pega aquí tu código"
              autoComplete="off"
              className={CLASES_DE_CAMPO}
            />
          </Campo>
          {error && <Aviso tono="mal" titulo={error.titulo} />}
          <div className="flex justify-end">
            <Boton type="submit" variante="primario">
              Continuar
            </Boton>
          </div>
        </form>
      )}

      {paso === 1 && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void guardarImpresora()
          }}
          className="space-y-5"
        >
          <header>
            <h1 ref={titulo} tabIndex={-1} className="text-2xl font-bold tracking-tight outline-none">
              Elige tu impresora
            </h1>
            <p className="mt-1 text-secundario">
              Tiene que estar encendida y conectada. Si tienes otra, la agregas después en Configuración.
            </p>
          </header>
          <CamposDeImpresora
            valores={valores}
            poner={(k, v) => {
              setError(null)
              setValores((antes) => ({ ...antes, [k]: v }))
            }}
          />
          {error && <Aviso tono="mal" titulo={error.titulo} />}
          <div className="flex justify-between">
            <Boton variante="discreto" onClick={() => irA(0)}>
              Atrás
            </Boton>
            <Boton type="submit" variante="primario" ocupado={ocupado}>
              {ocupado ? 'Guardando…' : 'Guardar y continuar'}
            </Boton>
          </div>
        </form>
      )}

      {paso === 2 && (
        <div className="space-y-5">
          <header>
            <h1 ref={titulo} tabIndex={-1} className="text-2xl font-bold tracking-tight outline-none">
              {enviada ? '¿Salió el papel?' : 'Imprime una prueba'}
            </h1>
            <p className="mt-1 text-secundario">
              {enviada
                ? 'Mira la impresora. Si salió, tus pedidos también saldrán.'
                : 'Usa el mismo camino que un pedido de verdad.'}
            </p>
          </header>
          {error && (
            <Aviso tono="mal" titulo={error.titulo}>
              {error.detalle}
            </Aviso>
          )}
          {enviada && (
            <Interruptor
              etiqueta="Abrir al encender la PC"
              descripcion="Así no hay que acordarse de abrirlo cada día."
              activo={conWindows}
              alCambiar={setConWindows}
            />
          )}
          <div className="flex justify-between">
            <Boton variante="discreto" onClick={() => irA(1)}>
              {enviada ? 'No salió' : 'Cambiar impresora'}
            </Boton>
            {enviada ? (
              <Boton variante="primario" onClick={() => void terminar()}>
                Sí, terminar
              </Boton>
            ) : (
              <Boton variante="primario" ocupado={ocupado} onClick={() => void probar()}>
                {ocupado ? 'Imprimiendo…' : 'Imprimir prueba'}
              </Boton>
            )}
          </div>
        </div>
      )}
    </main>
  )
}
