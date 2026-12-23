const { app, BrowserWindow, ipcMain, shell, screen, Tray, Menu, Notification, nativeImage } = require('electron')
const path = require('path')

let mainWindow = null
let tray = null
let currentMode = 'pet' // 'pet' | 'studio'
let isQuitting = false

const PET_COLLAPSED = { width: 280, height: 360 }
const PET_EXPANDED = { width: 650, height: 640 }

function getIconPath() {
  return path.join(__dirname, '../src/assets/pet-avatar.jpg')
}

function loadAppUrl(win, mode) {
  const devServerUrl = process.env.VITE_DEV_SERVER_URL
  const hash = mode === 'pet' ? '#mode=pet' : '#mode=studio'
  if (devServerUrl) {
    win.loadURL(`${devServerUrl.replace(/\/$/, '')}/${hash}`)
  } else {
    win.loadFile(path.join(__dirname, '../dist/index.html'), { hash: mode === 'pet' ? 'mode=pet' : 'mode=studio' })
  }
}

function createWindow(mode = 'pet') {
  currentMode = mode
  const oldWin = mainWindow

  const display = screen.getPrimaryDisplay()
  const { width: workW, height: workH } = display.workAreaSize

  const isPet = mode === 'pet'
  const winWidth = isPet ? PET_EXPANDED.width : 1160
  const winHeight = isPet ? PET_EXPANDED.height : 760

  const win = new BrowserWindow({
    width: winWidth,
    height: winHeight,
    minWidth: isPet ? 240 : 820,
    minHeight: isPet ? 300 : 560,
    x: isPet ? Math.max(0, workW - winWidth - 20) : undefined,
    y: isPet ? Math.max(0, workH - winHeight - 16) : undefined,
    title: '智能桌宠 · Smart Desk Pet',
    frame: !isPet,
    transparent: isPet,
    hasShadow: !isPet,
    alwaysOnTop: isPet,
    resizable: !isPet,
    backgroundColor: isPet ? '#00000000' : '#f8fafc',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })

  if (isPet) {
    win.setAlwaysOnTop(true, 'floating')
  }

  loadAppUrl(win, mode)

  win.once('ready-to-show', () => {
    win.show()
    if (oldWin && !oldWin.isDestroyed()) {
      oldWin.destroy()
    }
  })

  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url)
    return { action: 'deny' }
  })

  win.on('close', (e) => {
    if (!isQuitting && tray && currentMode === 'pet') {
      e.preventDefault()
      win.hide()
    }
  })

  win.on('closed', () => {
    if (mainWindow === win) {
      mainWindow = null
    }
  })

  mainWindow = win
  updateTrayMenu()
}

function updateTrayMenu() {
  if (!tray) return
  const menu = Menu.buildFromTemplate([
    {
      label: mainWindow && mainWindow.isVisible() ? '隐藏桌面小助理' : '显示桌面小助理',
      click: () => {
        if (!mainWindow) {
          createWindow(currentMode)
        } else if (mainWindow.isVisible()) {
          mainWindow.hide()
        } else {
          mainWindow.show()
          mainWindow.focus()
        }
        updateTrayMenu()
      },
    },
    { type: 'separator' },
    {
      label: '切换为：桌面浮窗小助理',
      type: 'radio',
      checked: currentMode === 'pet',
      click: () => {
        if (currentMode !== 'pet') createWindow('pet')
      },
    },
    {
      label: '切换为：完整工作台窗口',
      type: 'radio',
      checked: currentMode === 'studio',
      click: () => {
        if (currentMode !== 'studio') createWindow('studio')
      },
    },
    { type: 'separator' },
    {
      label: '退出智能桌宠',
      click: () => {
        isQuitting = true
        app.quit()
      },
    },
  ])
  tray.setContextMenu(menu)
}

function createTray() {
  try {
    const icon = nativeImage.createFromPath(getIconPath()).resize({ width: 20, height: 20 })
    tray = new Tray(icon)
    tray.setToolTip('智能桌宠 · 桌面小助理')
    tray.on('click', () => {
      if (!mainWindow) {
        createWindow(currentMode)
      } else if (mainWindow.isVisible()) {
        mainWindow.focus()
      } else {
        mainWindow.show()
      }
    })
    updateTrayMenu()
  } catch {
    // Tray icon optional on headless Linux
  }
}

ipcMain.handle('window:set-always-on-top', (_event, enabled) => {
  if (mainWindow) {
    mainWindow.setAlwaysOnTop(Boolean(enabled), enabled ? 'floating' : 'normal')
    return mainWindow.isAlwaysOnTop()
  }
  return false
})

ipcMain.handle('window:set-mode', (_event, mode) => {
  const target = mode === 'studio' ? 'studio' : 'pet'
  if (target !== currentMode) {
    createWindow(target)
  }
  return currentMode
})

ipcMain.handle('window:resize-pet', (_event, { expanded }) => {
  if (!mainWindow || currentMode !== 'pet') return
  const target = expanded ? PET_EXPANDED : PET_COLLAPSED
  const bounds = mainWindow.getBounds()
  const rightEdge = bounds.x + bounds.width
  const bottomEdge = bounds.y + bounds.height
  const nextX = Math.max(0, rightEdge - target.width)
  const nextY = Math.max(0, bottomEdge - target.height)
  mainWindow.setBounds({ x: nextX, y: nextY, width: target.width, height: target.height }, true)
})

ipcMain.handle('window:move-by', (_event, { dx, dy }) => {
  if (!mainWindow || currentMode !== 'pet') return
  const [x, y] = mainWindow.getPosition()
  mainWindow.setPosition(Math.round(x + dx), Math.round(y + dy))
})

ipcMain.handle('app:notify', (_event, { title, body }) => {
  if (Notification.isSupported()) {
    const n = new Notification({
      title: title || '智能桌宠提醒',
      body: body || '',
      icon: getIconPath(),
    })
    n.on('click', () => {
      if (mainWindow) {
        mainWindow.show()
        mainWindow.focus()
      }
    })
    n.show()
    return true
  }
  return false
})

ipcMain.handle('app:get-info', () => ({
  version: app.getVersion(),
  platform: process.platform,
  isElectron: true,
  mode: currentMode,
}))

app.whenReady().then(() => {
  createTray()
  createWindow('pet')

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow(currentMode)
    } else if (mainWindow) {
      mainWindow.show()
    }
  })
})

app.on('before-quit', () => {
  isQuitting = true
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
