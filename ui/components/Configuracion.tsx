import { useEffect, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import type { EstadoDeLaApp, Valores } from '../../electron/ipc-types'
import CamposDeImpresora, { faltaEnImpresora, VALORES_INICIALES } from './CamposDeImpresora'
import { Aviso, Boton, Campo, CLASES_DE_CAMPO, Interruptor, Seccion } from './piezas'

export default function Configuracion({ estado, alSalir }: { estado: EstadoDeLaApp; alSalir: () => void }) {
  const [valores, setValores] = useState<Valores | null>(null)
  const [hayCodigo, setHayCodigo] = useState(false)
  const [codigo, setCodigo] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void window.api.leerConfig().then((c) => {
      setValores({ ...VALORES_INICIALES, PRINTER_TYPE: 'network', ...c.valores })
      setHayCodigo(c.hayCodigo)
    })
  }, [])
  if (!valores) return null

  const poner = (k: string, v: string) => {
    setError(null)
    setValores((antes) => ({ ...antes, [k]: v }))
  }

  async function guardar() {
    if (!hayCodigo && !codigo.trim()) return setError('Falta el código de vinculación.')
    const falta = faltaEnImpresora(valores!)
    if (falta) return setError(falta)
    setGuardando(true)
    const r = await window.api.guardarConfig({ ...valores!, MANDO_AGENT_TOKEN: codigo })
    setGuardando(false)
    if (!r.ok) return setError(r.error)
    alSalir()
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        void guardar()
      }}
      className="flex min-h-0 flex-1 flex-col"
    >
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-2xl space-y-4 px-6 py-6">
          <div className="flex items-center gap-2">
            <Boton variante="discreto" onClick={alSalir} aria-label="Volver" className="-ml-2 w-9 px-0!">
              <ArrowLeft size={18} aria-hidden />
            </Boton>
            <h1 className="text-xl font-bold tracking-tight">Configuración</h1>
          </div>

          <Seccion titulo="Impresora">
            <CamposDeImpresora valores={valores} poner={poner} />
          </Seccion>

          <Seccion titulo="Vinculación con Mando">
            <Campo
              etiqueta="Código de vinculación"
              ayuda={hayCodigo ? 'Ya hay uno guardado. Escribe aquí solo si quieres cambiarlo.' : undefined}
            >
              <input
                type="password"
                value={codigo}
                onChange={(e) => {
                  setError(null)
                  setCodigo(e.target.value)
                }}
                placeholder={hayCodigo ? '••••••••••••' : 'Pega aquí tu código'}
                autoComplete="off"
                className={CLASES_DE_CAMPO}
              />
            </Campo>
          </Seccion>

          <Seccion>
            <Interruptor
              etiqueta="Abrir al encender la PC"
              descripcion="Arranca junto al reloj, sin mostrar la ventana."
              activo={estado.iniciarConWindows}
              alCambiar={(v) => void window.api.ponerInicioConWindows(v)}
            />
          </Seccion>

          <details className="rounded-tarjeta border border-linea bg-tarjeta px-5 py-4">
            <summary className="cursor-pointer text-sm font-semibold">Opciones para soporte</summary>
            <div className="mt-4 space-y-4">
              <Campo etiqueta="Servidor de Mando" ayuda="No lo cambies salvo que soporte te lo pida.">
                <input
                  type="url"
                  value={valores.MANDO_BACKEND_URL ?? ''}
                  onChange={(e) => poner('MANDO_BACKEND_URL', e.target.value)}
                  spellCheck={false}
                  className={CLASES_DE_CAMPO}
                />
              </Campo>
              <Boton onClick={() => void window.api.abrirArchivoDeConfig()}>Abrir archivo de configuración</Boton>
              <p className="text-[13px] text-secundario">Versión {estado.version}</p>
            </div>
          </details>
        </div>
      </div>

      <footer className="border-t border-linea bg-tarjeta">
        <div className="mx-auto w-full max-w-2xl space-y-3 px-6 py-3">
          {error && <Aviso tono="mal" titulo={error} />}
          <div className="flex justify-end gap-2">
            <Boton onClick={alSalir}>Cancelar</Boton>
            <Boton type="submit" variante="primario" ocupado={guardando}>
              {guardando ? 'Guardando…' : 'Guardar cambios'}
            </Boton>
          </div>
        </div>
      </footer>
    </form>
  )
}
