import { contextBridge, ipcRenderer } from 'electron'
import type { ApiDelAgente, EstadoDeLaApp } from './ipc-types'

const api: ApiDelAgente = {
  leerEstado: () => ipcRenderer.invoke('estado:leer'),
  alCambiar: (cb) => {
    const oyente = (_: Electron.IpcRendererEvent, e: EstadoDeLaApp) => cb(e)
    ipcRenderer.on('estado', oyente)
    return () => ipcRenderer.removeListener('estado', oyente)
  },
  leerConfig: () => ipcRenderer.invoke('config:leer'),
  guardarConfig: (valores) => ipcRenderer.invoke('config:guardar', valores),
  listarImpresoras: () => ipcRenderer.invoke('impresoras:listar'),
  imprimirPrueba: (id) => ipcRenderer.invoke('impresora:prueba', id),
  reintentar: () => ipcRenderer.invoke('cola:reintentar'),
  reimprimir: (id) => ipcRenderer.invoke('cola:reimprimir', id),
  confirmar: (id) => ipcRenderer.invoke('cola:confirmar', id),
  descartar: (id) => ipcRenderer.invoke('cola:descartar', id),
  ponerInicioConWindows: (activo) => ipcRenderer.invoke('app:inicio-con-windows', activo),
  instalarActualizacion: () => ipcRenderer.invoke('app:actualizar'),
  abrirArchivoDeConfig: () => ipcRenderer.invoke('app:abrir-config'),
}

contextBridge.exposeInMainWorld('api', api)
