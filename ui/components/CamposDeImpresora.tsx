import { useCallback, useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import type { Valores } from '../../electron/ipc-types'
import { Boton, Campo, CLASES_DE_CAMPO } from './piezas'

export const VALORES_INICIALES: Valores = {
  MANDO_BACKEND_URL: 'https://api.mando.uno',
  PRINTER_TYPE: 'windows',
  PRINTER_HOST: '',
  PRINTER_PORT: '9100',
  SERIAL_PATH: '',
  SERIAL_BAUD_RATE: '9600',
  PRINTER_NAME: '',
  PAPER_WIDTH: '80mm',
}

const CONEXIONES = [
  { valor: 'windows', titulo: 'Cable USB', ayuda: 'La más común. Ya está instalada en Windows.' },
  { valor: 'network', titulo: 'Red o WiFi', ayuda: 'Tiene su propia dirección IP.' },
  { valor: 'serial', titulo: 'Puerto COM', ayuda: 'Figura como COM1, COM3…' },
]

/** Qué falta para poder imprimir, o `null` si está completo. */
export function faltaEnImpresora(v: Valores): string | null {
  if (v.PRINTER_TYPE === 'windows' && !v.PRINTER_NAME?.trim()) return 'Elige tu impresora.'
  if (v.PRINTER_TYPE === 'network' && !v.PRINTER_HOST?.trim()) return 'Escribe la dirección IP de la impresora.'
  if (v.PRINTER_TYPE === 'serial' && !v.SERIAL_PATH?.trim()) return 'Escribe el puerto, por ejemplo COM3.'
  return null
}

function Opcion({
  grupo,
  marcada,
  alElegir,
  titulo,
  ayuda,
}: {
  grupo: string
  marcada: boolean
  alElegir: () => void
  titulo: string
  ayuda?: string
}) {
  return (
    <label
      className={`block cursor-pointer rounded-control border px-3.5 py-3 transition-colors duration-[180ms] ease-mando has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-marca-fuerte ${
        marcada ? 'border-marca-fuerte bg-info-fondo' : 'border-linea-campo bg-tarjeta hover:bg-apagado'
      }`}
    >
      <input type="radio" name={grupo} checked={marcada} onChange={alElegir} className="sr-only" />
      <span className="block text-sm font-semibold">{titulo}</span>
      {ayuda && <span className="block text-[13px] text-secundario">{ayuda}</span>}
    </label>
  )
}

export default function CamposDeImpresora({
  valores,
  poner,
}: {
  valores: Valores
  poner: (clave: string, valor: string) => void
}) {
  const tipo = valores.PRINTER_TYPE
  const [impresoras, setImpresoras] = useState<string[] | null>(null)

  const buscar = useCallback(() => {
    setImpresoras(null)
    void window.api.listarImpresoras().then(setImpresoras)
  }, [])
  useEffect(() => {
    if (tipo === 'windows') buscar()
  }, [tipo, buscar])

  const guardada = valores.PRINTER_NAME ?? ''

  return (
    <div className="space-y-5">
      <fieldset>
        <legend className="mb-1.5 text-[13px] font-semibold">¿Cómo está conectada?</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {CONEXIONES.map((c) => (
            <Opcion
              key={c.valor}
              grupo="conexion"
              marcada={tipo === c.valor}
              alElegir={() => poner('PRINTER_TYPE', c.valor)}
              titulo={c.titulo}
              ayuda={c.ayuda}
            />
          ))}
        </div>
      </fieldset>

      {tipo === 'windows' && (
        <div className="flex items-end gap-2">
          <div className="min-w-0 flex-1">
            <Campo etiqueta="Impresora">
              <select
                value={guardada}
                onChange={(e) => poner('PRINTER_NAME', e.target.value)}
                className={CLASES_DE_CAMPO}
                disabled={impresoras === null}
              >
                <option value="">
                  {impresoras === null
                    ? 'Buscando impresoras…'
                    : impresoras.length === 0
                      ? 'No encontramos impresoras instaladas'
                      : 'Elige una impresora'}
                </option>
                {/* La guardada puede no aparecer si está apagada: se conserva. */}
                {guardada && !impresoras?.includes(guardada) && (
                  <option value={guardada}>
                    {impresoras === null ? guardada : `${guardada} (no aparece ahora)`}
                  </option>
                )}
                {impresoras?.map((nombre) => (
                  <option key={nombre} value={nombre}>
                    {nombre}
                  </option>
                ))}
              </select>
            </Campo>
          </div>
          <Boton onClick={buscar} disabled={impresoras === null} className="min-h-10">
            <RefreshCw size={16} aria-hidden /> Buscar
          </Boton>
        </div>
      )}

      {tipo === 'network' && (
        <div className="grid grid-cols-[minmax(0,1fr)_110px] gap-2">
          <Campo etiqueta="Dirección IP" ayuda="Suele salir en el papel de autoprueba de la impresora.">
            <input
              value={valores.PRINTER_HOST ?? ''}
              onChange={(e) => poner('PRINTER_HOST', e.target.value.trim())}
              placeholder="192.168.1.100"
              spellCheck={false}
              className={CLASES_DE_CAMPO}
            />
          </Campo>
          <Campo etiqueta="Puerto">
            <input
              inputMode="numeric"
              value={valores.PRINTER_PORT ?? ''}
              onChange={(e) => poner('PRINTER_PORT', e.target.value.replace(/\D/g, '').slice(0, 5))}
              className={CLASES_DE_CAMPO}
            />
          </Campo>
        </div>
      )}

      {tipo === 'serial' && (
        <div className="grid grid-cols-2 gap-2">
          <Campo etiqueta="Puerto" ayuda="Míralo en el Administrador de dispositivos.">
            <input
              value={valores.SERIAL_PATH ?? ''}
              onChange={(e) => poner('SERIAL_PATH', e.target.value.trim())}
              placeholder="COM3"
              spellCheck={false}
              className={CLASES_DE_CAMPO}
            />
          </Campo>
          <Campo etiqueta="Velocidad" ayuda="Casi siempre 9600.">
            <input
              inputMode="numeric"
              value={valores.SERIAL_BAUD_RATE ?? ''}
              onChange={(e) => poner('SERIAL_BAUD_RATE', e.target.value.replace(/\D/g, '').slice(0, 7))}
              className={CLASES_DE_CAMPO}
            />
          </Campo>
        </div>
      )}

      <fieldset>
        <legend className="mb-1.5 text-[13px] font-semibold">Ancho del papel</legend>
        <div className="grid grid-cols-2 gap-2">
          {[
            { valor: '80mm', titulo: '80 mm', ayuda: 'El más usado' },
            { valor: '58mm', titulo: '58 mm', ayuda: 'Papel angosto' },
          ].map((p) => (
            <Opcion
              key={p.valor}
              grupo="papel"
              marcada={valores.PAPER_WIDTH === p.valor}
              alElegir={() => poner('PAPER_WIDTH', p.valor)}
              titulo={p.titulo}
              ayuda={p.ayuda}
            />
          ))}
        </div>
      </fieldset>
    </div>
  )
}
