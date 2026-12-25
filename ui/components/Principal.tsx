import { useState } from 'react'
import { Cloud, Monitor, Printer, RotateCw } from 'lucide-react'
import type { EstadoDeLaApp, ImpresoraEnPantalla, TicketEnPantalla } from '../../electron/ipc-types'
import { explicarFallo } from '../../src/explicar'
import { conexionDe, ETIQUETA_DE_ESTADO, hora, nombreDelTicket, pideDecision, resumirEstado, type Tono } from '../estado'
import { Aviso, Boton, colorDe, EstadoPill } from './piezas'

const DESCRIPCION_DE_CONEXION: Record<EstadoDeLaApp['conexion']['estado'], { texto: string; tono: Tono }> = {
  conectado: { texto: 'Conectado', tono: 'bien' },
  conectando: { texto: 'Conectando…', tono: 'neutro' },
  sin_conexion: { texto: 'Sin conexión', tono: 'aviso' },
  rechazado: { texto: 'Código no aceptado', tono: 'mal' },
  sin_configurar: { texto: 'Sin configurar', tono: 'neutro' },
  error: { texto: 'Sin conexión', tono: 'neutro' },
}

function Nodo({ icono: Icono, nombre, detalle, tono }: { icono: typeof Cloud; nombre: string; detalle: string; tono: Tono }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col items-center text-center">
      <span className={`flex size-11 items-center justify-center rounded-control ${colorDe(tono)}`}>
        <Icono size={20} aria-hidden />
      </span>
      <p className="mt-2 w-full truncate text-sm font-semibold" title={nombre}>
        {nombre}
      </p>
      <p className="w-full truncate text-[13px] text-secundario" title={detalle}>
        {detalle}
      </p>
    </div>
  )
}

const Via = ({ bien }: { bien: boolean }) => (
  <div aria-hidden className={`mt-[21px] h-0.5 w-10 shrink-0 rounded-full ${bien ? 'bg-bien' : 'bg-linea-campo'}`} />
)

const ESTADO_DE_IMPRESORA: Record<ImpresoraEnPantalla['estado'], { texto: string; tono: Tono }> = {
  lista: { texto: 'Lista', tono: 'bien' },
  falla: { texto: 'Con problemas', tono: 'mal' },
  desconocido: { texto: 'Sin probar', tono: 'neutro' },
}

/** Con varias, cada una por su nombre y con su prueba: así se ve si están cambiadas. */
function FilaDeImpresora({ impresora: i }: { impresora: ImpresoraEnPantalla }) {
  const [ocupado, setOcupado] = useState(false)
  const estado = ESTADO_DE_IMPRESORA[i.estado]
  return (
    <li className="flex items-center gap-3 border-t border-linea py-2.5">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold" title={i.nombre}>
          {i.nombre}
        </p>
        <p className="truncate text-[13px] text-secundario" title={i.destino}>
          {[i.destino, conexionDe(i)].filter(Boolean).join(' · ')}
        </p>
      </div>
      <EstadoPill tono={estado.tono}>{estado.texto}</EstadoPill>
      <Boton
        variante="discreto"
        className="px-3!"
        ocupado={ocupado}
        aria-label={`Imprimir prueba en ${i.nombre}`}
        onClick={() => {
          setOcupado(true)
          void window.api.imprimirPrueba(i.id).finally(() => setOcupado(false))
        }}
      >
        {ocupado ? 'Un momento…' : 'Probar'}
      </Boton>
    </li>
  )
}

/** En cuál salió solo se dice si hay más de una. */
const subtitulo = (t: TicketEnPantalla, impresoras: ImpresoraEnPantalla[]) =>
  [t.referencia, t.detalle, impresoras.length > 1 && impresoras.find((i) => i.id === t.impresoraId)?.nombre]
    .filter(Boolean)
    .join(' · ')

/** Un ticket que necesita que alguien decida qué hacer con él. */
function PorResolver({ ticket: t, impresoras }: { ticket: TicketEnPantalla; impresoras: ImpresoraEnPantalla[] }) {
  const nombre = nombreDelTicket(t)
  const que =
    t.estado === 'por_confirmar'
      ? { titulo: `¿Salió ${t.tipo === 'CASH_CLOSE' ? 'el cierre' : 'este papel'}?`, texto: 'La impresora se cortó y no sabemos si llegó a salir.' }
      : t.estado === 'vencido'
        ? { titulo: 'No salió a tiempo', texto: 'Esperó más de media hora. Revisa si todavía hace falta.' }
        : { titulo: explicarFallo(t.error).titulo, texto: explicarFallo(t.error).queHacer }
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-3 border-t border-linea py-3 first:border-t-0">
      <div className="min-w-52 flex-1">
        <p className="text-sm font-semibold">{que.titulo}</p>
        <p className="text-[13px] text-secundario">{que.texto}</p>
        <p className="mt-0.5 text-[13px]" title={t.error}>
          {[nombre, subtitulo(t, impresoras), hora(t.recibido)].filter(Boolean).join(' · ')}
        </p>
      </div>
      <div className="flex gap-2">
        {t.estado === 'por_confirmar' ? (
          <Boton onClick={() => void window.api.confirmar(t.id)}>Sí, salió</Boton>
        ) : (
          <Boton variante="discreto" onClick={() => void window.api.descartar(t.id)}>
            Descartar
          </Boton>
        )}
        {t.sePuedeReimprimir && (
          <Boton onClick={() => void window.api.reimprimir(t.id)}>
            {t.estado === 'por_confirmar' ? 'No, imprimir otra vez' : 'Imprimir ahora'}
          </Boton>
        )}
      </div>
    </li>
  )
}

function Fila({ ticket: t, impresoras }: { ticket: TicketEnPantalla; impresoras: ImpresoraEnPantalla[] }) {
  const estado = ETIQUETA_DE_ESTADO[t.estado]
  const [recien, setRecien] = useState(false)
  const nombre = nombreDelTicket(t)
  return (
    <li className="flex items-center gap-3 border-t border-linea py-2.5">
      <span className="w-11 shrink-0 text-[13px] text-secundario tabular-nums">{hora(t.recibido)}</span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">
          {nombre}
          {t.reimpresionDe && <span className="font-normal text-secundario"> (reimpresión)</span>}
        </p>
        <p className="truncate text-[13px] text-secundario" title={subtitulo(t, impresoras)}>
          {subtitulo(t, impresoras) || 'Sin referencia'}
        </p>
      </div>
      <EstadoPill tono={estado.tono}>{estado.texto}</EstadoPill>
      <span className="flex w-28 shrink-0 justify-end">
        {t.estado === 'en_espera' ? (
          <Boton variante="discreto" className="px-3!" onClick={() => void window.api.descartar(t.id)}>
            Cancelar
          </Boton>
        ) : t.sePuedeReimprimir && t.estado === 'impreso' ? (
          <Boton
            variante="discreto"
            className="px-3!"
            // Un doble clic no debe sacar dos papeles.
            disabled={recien}
            aria-label={`Reimprimir ${nombre} ${t.referencia ?? ''}`.trim()}
            onClick={() => {
              setRecien(true)
              setTimeout(() => setRecien(false), 2_000)
              void window.api.reimprimir(t.id)
            }}
          >
            <RotateCw size={15} aria-hidden /> Reimprimir
          </Boton>
        ) : null}
      </span>
    </li>
  )
}

export default function Principal({ estado, abrirConfig }: { estado: EstadoDeLaApp; abrirConfig: () => void }) {
  const [ocupado, setOcupado] = useState(false)
  const [pruebaOk, setPruebaOk] = useState(false)
  const [instalando, setInstalando] = useState(false)

  const resumen = resumirEstado(estado)
  const { impresoras, conexion, actualizacion } = estado
  const varias = impresoras.length > 1
  const conProblemas = impresoras.filter((i) => i.estado === 'falla').length
  const todasListas = impresoras.every((i) => i.estado === 'lista')
  const porResolver = estado.tickets.filter(pideDecision)
  const lista = estado.tickets.filter((t) => !pideDecision(t) && t.estado !== 'descartado')
  const enLinea = DESCRIPCION_DE_CONEXION[conexion.estado]

  async function actuar() {
    if (resumen.accion?.tipo === 'configurar') return abrirConfig()
    setOcupado(true)
    setPruebaOk(false)
    if (resumen.accion?.tipo === 'reintentar') {
      await window.api.reintentar()
      // El resultado llega solo con el estado; esto evita que parezca que no hizo nada.
      await new Promise((r) => setTimeout(r, 600))
    } else {
      // Si falla, el motivo ya aparece arriba: es el mismo estado de la impresora.
      setPruebaOk((await window.api.imprimirPrueba(resumen.accion?.impresoraId)).ok)
    }
    setOcupado(false)
  }

  return (
    <main className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-3xl space-y-5 px-6 py-6">
        <section className="rounded-tarjeta border border-linea bg-tarjeta p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-60 flex-1" aria-live="polite">
              <h1 className="text-2xl font-bold tracking-tight">{resumen.titulo}</h1>
              <p className="mt-1 max-w-prose text-secundario">{resumen.detalle}</p>
            </div>
            {resumen.accion && (
              <Boton variante="primario" ocupado={ocupado} onClick={() => void actuar()}>
                {ocupado ? 'Un momento…' : resumen.accion.texto}
              </Boton>
            )}
          </div>

          <div className="mt-6 flex items-start">
            <Nodo icono={Cloud} nombre="Mando" detalle={enLinea.texto} tono={enLinea.tono} />
            <Via bien={conexion.estado === 'conectado'} />
            <Nodo icono={Monitor} nombre="Esta PC" detalle="Funcionando" tono="bien" />
            <Via bien={todasListas} />
            <Nodo
              icono={Printer}
              nombre={varias ? `${impresoras.length} impresoras` : impresoras[0]!.destino || 'Impresora'}
              detalle={
                conProblemas > 0
                  ? varias
                    ? `${conProblemas} con problemas`
                    : 'Con problemas'
                  : varias
                    ? todasListas
                      ? 'Listas'
                      : 'Conectadas a esta PC'
                    : conexionDe(impresoras[0]!)
              }
              tono={conProblemas > 0 ? 'mal' : todasListas ? 'bien' : 'neutro'}
            />
          </div>

          {varias && (
            <ul className="mt-5">
              {impresoras.map((i) => (
                <FilaDeImpresora key={i.id} impresora={i} />
              ))}
            </ul>
          )}

          {resumen.tecnico && (
            <details className="mt-5 text-[13px] text-secundario">
              <summary className="cursor-pointer">Detalle para soporte</summary>
              <p className="mt-1 break-words select-text">{resumen.tecnico}</p>
            </details>
          )}
        </section>

        {pruebaOk && resumen.tono !== 'mal' && (
          <Aviso tono="bien" titulo="Prueba enviada">
            {varias ? 'Cada papel dice en qué impresora salió.' : 'Si el papel salió, todo está bien.'}
          </Aviso>
        )}

        {actualizacion.estado === 'lista' && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-control bg-info-fondo px-4 py-3">
            <p className="text-sm">
              <span className="font-semibold">La versión {actualizacion.version} está lista.</span> Se instala sola cuando no
              haya pedidos.
            </p>
            <Boton
              ocupado={instalando}
              onClick={() => {
                setInstalando(true)
                void window.api.instalarActualizacion()
              }}
            >
              {instalando ? 'Actualizando…' : 'Actualizar ahora'}
            </Boton>
          </div>
        )}

        {porResolver.length > 0 && (
          <section className="rounded-tarjeta border border-aviso/40 bg-tarjeta px-5 py-3">
            <h2 className="py-1 text-base font-bold tracking-tight">Necesitan que decidas ({porResolver.length})</h2>
            <ul>
              {porResolver.map((t) => (
                <PorResolver key={t.id} ticket={t} impresoras={impresoras} />
              ))}
            </ul>
          </section>
        )}

        <section>
          <div className="flex items-baseline justify-between pb-2">
            <h2 className="text-base font-bold tracking-tight">Últimos tickets</h2>
            <span className="text-[13px] text-secundario">Se guardan 24 horas</span>
          </div>
          {lista.length === 0 ? (
            <p className="rounded-tarjeta border border-dashed border-linea-campo px-5 py-8 text-center text-secundario">
              Todavía no hay tickets. El próximo pedido aparecerá aquí.
            </p>
          ) : (
            <ul>
              {lista.map((t) => (
                <Fila key={t.id} ticket={t} impresoras={impresoras} />
              ))}
            </ul>
          )}
        </section>
      </div>
    </main>
  )
}
