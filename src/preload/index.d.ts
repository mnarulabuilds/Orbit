import type { OrbitAPI } from './index'

declare global {
  interface Window {
    orbit: OrbitAPI
  }
}

export {}
