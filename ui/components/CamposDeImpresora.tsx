import { useCallback, useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import type { Valores } from '../../electron/ipc-types'
import { claveDeImpresora, PUESTO_PRINCIPAL, type DatoDeImpresora } from '../../src/claves-de-impresora'
import { enMac } from '../estado'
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
  { valor: 'windows', titulo: 'Cable USB', ayuda: `La más común. Ya está ${enMac ? 'agregada en este Mac' : 'instalada en Windows'}.` },
  { valor: 'network', titulo: 'Red o WiFi', ayuda: 'Tiene su propia dirección IP.' },
  enMac
    ? { valor: 'serial', titulo: 'Puerto serie', ayuda: 'Empieza con /dev/cu.' }
    : { valor: 'serial', titulo: 'Puerto COM', ayuda: 'Figura como COM1, COM3…' },
]

const PUERTO_DE_EJEMPLO = enMac ? '/dev/cu.usbserial-110' : 'COM3'

/** Lo que trae una impresora recién agregada. */
export const valoresDeOtraImpresora = (id: string): Valores => ({
  [claveDeImpresora(id, 'TYPE')]: 'network',
  [claveDeImpresora(id, 'PORT')]: '9100',
  [claveDeImpresora(id, 'SERIAL_BAUD_RATE')]: '9600',
  [claveDeImpresora(id, 'PAPER_WIDTH')]: '80mm',
})

/** Qué falta para poder imprimir, o `null` si está completo. */
export function faltaEnImpresora(v: Valores, id: string = PUESTO_PRINCIPAL): string | null {
  const falta = (dato: DatoDeImpresora) => !v[claveDeImpresora(id, dato)]?.trim()
  const tipo = v[claveDeImpresora(id, 'TYPE')]
  if (tipo === 'windows' && falta('NAME')) return 'Elige tu impresora.'
  if (tipo === 'network' && falta('HOST')) return 'Escribe la dirección IP de la impresora.'
  if (tipo === 'serial' && falta('SERIAL_PATH')) return `Escribe el puerto, por ejemplo ${PUERTO_DE_EJEMPLO}.`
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
  id = PUESTO_PRINCIPAL,
}: {
  valores: Valores
  poner: (clave: string, valor: string) => void
  id?: string
}) {
  const valor = (dato: DatoDeImpresora) => valores[claveDeImpresora(id, dato)] ?? ''
  const cambiar = (dato: DatoDeImpresora, v: string) => poner(claveDeImpresora(id, dato), v)
  const tipo = valor('TYPE')
  const [impresoras, setImpresoras] = useState<string[] | null>(null)

  const buscar = useCallback(() => {
    setImpresoras(null)
    void window.api.listarImpresoras().then(setImpresoras)
  }, [])
  useEffect(() => {
    if (tipo === 'windows') buscar()
  }, [tipo, buscar])

  const guardada = valor('NAME')

  return (
    <div className="space-y-5">
      <fieldset>
        <legend className="mb-1.5 text-[13px] font-semibold">¿Cómo está conectada?</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {CONEXIONES.map((c) => (
            <Opcion
              key={c.valor}
              grupo={`conexion-${id}`}
              marcada={tipo === c.valor}
              alElegir={() => cambiar('TYPE', c.valor)}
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
                onChange={(e) => cambiar('NAME', e.target.value)}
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
              value={valor('HOST')}
              onChange={(e) => cambiar('HOST', e.target.value.trim())}
              placeholder="192.168.1.100"
              spellCheck={false}
              className={CLASES_DE_CAMPO}
            />
          </Campo>
          <Campo etiqueta="Puerto">
            <input
              inputMode="numeric"
              value={valor('PORT')}
              onChange={(e) => cambiar('PORT', e.target.value.replace(/\D/g, '').slice(0, 5))}
              className={CLASES_DE_CAMPO}
            />
          </Campo>
        </div>
      )}

      {tipo === 'serial' && (
        <div className="grid grid-cols-2 gap-2">
          <Campo etiqueta="Puerto" ayuda={enMac ? 'En la Terminal: ls /dev/cu.*' : 'Míralo en el Administrador de dispositivos.'}>
            <input
              value={valor('SERIAL_PATH')}
              onChange={(e) => cambiar('SERIAL_PATH', e.target.value.trim())}
              placeholder={PUERTO_DE_EJEMPLO}
              spellCheck={false}
              className={CLASES_DE_CAMPO}
            />
          </Campo>
          <Campo etiqueta="Velocidad" ayuda="Casi siempre 9600.">
            <input
              inputMode="numeric"
              value={valor('SERIAL_BAUD_RATE')}
              onChange={(e) => cambiar('SERIAL_BAUD_RATE', e.target.value.replace(/\D/g, '').slice(0, 7))}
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
              grupo={`papel-${id}`}
              marcada={valor('PAPER_WIDTH') === p.valor}
              alElegir={() => cambiar('PAPER_WIDTH', p.valor)}
              titulo={p.titulo}
              ayuda={p.ayuda}
            />
          ))}
        </div>
      </fieldset>
    </div>
  )
}
