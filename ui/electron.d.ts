import type { ApiDelAgente } from '../electron/ipc-types'

declare global {
  interface Window {
    api: ApiDelAgente
  }
}

export {}
