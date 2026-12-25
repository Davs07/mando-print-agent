import type { ButtonHTMLAttributes, ReactNode } from 'react'
import type { Tono } from '../estado'

/** Las piezas del kit de Mando Business que usa esta ventana, con su mismo nombre. */

const COLOR: Record<Tono, string> = {
  bien: 'bg-bien-fondo text-bien',
  aviso: 'bg-aviso-fondo text-aviso',
  mal: 'bg-mal-fondo text-mal',
  neutro: 'bg-neutro-fondo text-neutro',
  info: 'bg-info-fondo text-info',
}

export const colorDe = (tono: Tono): string => COLOR[tono]

export function EstadoPill({ tono, children }: { tono: Tono; children: ReactNode }) {
  return (
    <span className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${COLOR[tono]}`}>
      {children}
    </span>
  )
}

const BOTON = {
  primario: 'bg-marca text-white border-transparent hover:bg-[#1d4ed8]',
  secundario: 'bg-tarjeta text-tinta border-linea-campo hover:bg-apagado',
  discreto: 'bg-transparent text-secundario border-transparent hover:bg-apagado hover:text-tinta',
}

export function Boton({
  variante = 'secundario',
  ocupado,
  className = '',
  children,
  ...resto
}: ButtonHTMLAttributes<HTMLButtonElement> & { variante?: keyof typeof BOTON; ocupado?: boolean }) {
  return (
    <button
      type="button"
      {...resto}
      disabled={resto.disabled || ocupado}
      aria-busy={ocupado || undefined}
      className={`inline-flex min-h-9 shrink-0 items-center justify-center gap-2 rounded-control border px-4 text-sm font-semibold transition-colors duration-[180ms] ease-mando disabled:opacity-60 ${BOTON[variante]} ${className}`}
    >
      {children}
    </button>
  )
}

export function Aviso({ tono, titulo, children }: { tono: Tono; titulo: string; children?: ReactNode }) {
  return (
    <div role={tono === 'mal' ? 'alert' : 'status'} className={`rounded-control px-4 py-3 text-sm ${COLOR[tono]}`}>
      <p className="font-semibold">{titulo}</p>
      {children && <div className="mt-0.5">{children}</div>}
    </div>
  )
}

export function Seccion({ titulo, descripcion, children }: { titulo?: string; descripcion?: string; children: ReactNode }) {
  return (
    <section className="rounded-tarjeta border border-linea bg-tarjeta p-5">
      {titulo && <h2 className="text-base font-bold tracking-tight">{titulo}</h2>}
      {descripcion && <p className="mt-0.5 text-[13px] text-secundario">{descripcion}</p>}
      <div className={titulo ? 'mt-4' : ''}>{children}</div>
    </section>
  )
}

export const CLASES_DE_CAMPO =
  'min-h-10 w-full rounded-control border border-linea-campo bg-tarjeta px-3 text-sm text-tinta placeholder:text-secundario'

export function Campo({ etiqueta, ayuda, children }: { etiqueta: string; ayuda?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[13px] font-semibold">{etiqueta}</span>
      {children}
      {ayuda && <span className="mt-1 block text-[13px] text-secundario">{ayuda}</span>}
    </label>
  )
}

export function Interruptor({
  etiqueta,
  descripcion,
  activo,
  alCambiar,
}: {
  etiqueta: string
  descripcion?: string
  activo: boolean
  alCambiar: (v: boolean) => void
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div>
        <p className="text-sm font-semibold">{etiqueta}</p>
        {descripcion && <p className="text-[13px] text-secundario">{descripcion}</p>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={activo}
        aria-label={etiqueta}
        onClick={() => alCambiar(!activo)}
        className={`relative h-6 w-11 shrink-0 rounded-full transition-colors duration-[180ms] ease-mando ${activo ? 'bg-marca' : 'bg-linea-campo'}`}
      >
        <span
          className={`absolute left-0.5 top-0.5 size-5 rounded-full bg-white transition-transform duration-[180ms] ease-mando ${activo ? 'translate-x-5' : ''}`}
        />
      </button>
    </div>
  )
}
