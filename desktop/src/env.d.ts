/// <reference types="vite/client" />

declare global {
  interface Window {
    electronAPI?: {
      isElectron: boolean
      setAlwaysOnTop: (enabled: boolean) => Promise<boolean>
      setMode: (mode: 'pet' | 'studio') => Promise<'pet' | 'studio'>
      resizePet: (expanded: boolean) => Promise<void>
      moveBy: (dx: number, dy: number) => Promise<void>
      notify: (title: string, body: string) => Promise<boolean>
      getAppInfo: () => Promise<{ version: string; platform: string; isElectron: boolean; mode?: 'pet' | 'studio' }>
    }
  }
}

export {}
