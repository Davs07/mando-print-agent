import { useEffect, useState } from 'react'
import { Settings } from 'lucide-react'
import type { EstadoDeLaApp } from '../electron/ipc-types'
import Configuracion from './components/Configuracion'
import PrimerosPasos from './components/PrimerosPasos'
import Principal from './components/Principal'
import { Boton } from './components/piezas'

export default function App() {
  const [estado, setEstado] = useState<EstadoDeLaApp | null>(null)
  const [vista, setVista] = useState<'principal' | 'config' | 'pasos'>('principal')

  useEffect(() => {
    const recibir = (e: EstadoDeLaApp) => {
      setEstado(e)
      // Entrar a los pasos es automático; salir, no: al guardar la impresora ya
      // está «configurado», pero todavía falta la prueba.
      if (e.conexion.estado === 'sin_configurar') setVista('pasos')
    }
    const soltar = window.api.alCambiar(recibir)
    void window.api.leerEstado().then(recibir)
    return soltar
  }, [])

  if (!estado) return null
  const negocio = estado.tickets.find((t) => t.negocio)?.negocio

  return (
    <div className="flex h-screen flex-col select-none">
      <header className="flex shrink-0 items-center justify-between gap-4 border-b border-linea bg-tarjeta px-6 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span aria-hidden className="simbolo-mando size-6 shrink-0 text-marca-fuerte" />
          <span className="shrink-0 font-bold tracking-tight">Mando Impresión</span>
          {negocio && <span className="truncate text-[13px] text-secundario">{negocio}</span>}
        </div>
        {vista === 'principal' && (
          <Boton variante="discreto" onClick={() => setVista('config')} className="-mr-2 px-3!">
            <Settings size={17} aria-hidden /> Configuración
          </Boton>
        )}
      </header>

      {vista === 'pasos' ? (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <PrimerosPasos alTerminar={() => setVista('principal')} />
        </div>
      ) : vista === 'config' ? (
        <Configuracion estado={estado} alSalir={() => setVista('principal')} />
      ) : (
        <Principal estado={estado} abrirConfig={() => setVista('config')} />
      )}
    </div>
  )
}
