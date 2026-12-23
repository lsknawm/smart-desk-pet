/// <reference types="vite/client" />

declare global {
  interface Window {
    electronAPI?: {
      isElectron: boolean
      setAlwaysOnTop: (enabled: boolean) => Promise<boolean>
      getAppInfo: () => Promise<{ version: string; platform: string; isElectron: boolean }>
    }
  }
}

export {}
