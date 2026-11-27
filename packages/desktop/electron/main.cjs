// Electron main process.
// Dev: loads the Next.js dev server and runs the CLI with Bun.
// Packaged: serves the static UI over app:// and runs the bundled llmgw binary.
const { app, BrowserWindow, Menu, Tray, dialog, ipcMain, nativeImage, nativeTheme, net, protocol, shell } = require('electron')
const { spawn } = require('node:child_process')
const { existsSync, readFileSync, writeFileSync } = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

const PORT = Number(process.env.LLMGW_PORT) || 3456
const API = `http://127.0.0.1:${PORT}`
const ROOT = path.resolve(__dirname, '..', '..', '..')
const UI_DIR = path.join(__dirname, '..', 'out')
process.env.LLMGW_API = API

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }])

let server = null
let mainWindow = null
let tray = null
let quitting = false

// ---------- app settings (Settings page) ----------
const DEFAULTS = { theme: 'system', openAtLogin: false, alwaysOnTop: false, closeToTray: false }
const settingsFile = () => path.join(app.getPath('userData'), 'llmgw-desktop.json')
function readSettings() {
  try {
    return { ...DEFAULTS, ...JSON.parse(readFileSync(settingsFile(), 'utf8')) }
  } catch {
    return { ...DEFAULTS }
  }
}
function iconPath() {
  const packaged = path.join(process.resourcesPath, 'icon.png')
  return app.isPackaged && existsSync(packaged) ? packaged : path.join(__dirname, '..', 'build-resources', 'icon.png')
}
function showWindow() {
  if (!mainWindow) return createWindow()
  mainWindow.show()
  mainWindow.focus()
}
function ensureTray(on) {
  if (on && !tray) {
    tray = new Tray(nativeImage.createFromPath(iconPath()).resize({ width: 16, height: 16 }))
    tray.setToolTip('LLM Gateway Switcher')
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Open LLM Gateway Switcher', click: showWindow },
      { type: 'separator' },
      { label: 'Quit', click: () => { quitting = true; app.quit() } },
    ]))
    tray.on('click', showWindow)
  } else if (!on && tray) {
    tray.destroy()
    tray = null
  }
}
function applySettings(s) {
  nativeTheme.themeSource = ['dark', 'light', 'system'].includes(s.theme) ? s.theme : 'system'
  if (process.platform === 'win32' || process.platform === 'darwin') app.setLoginItemSettings({ openAtLogin: Boolean(s.openAtLogin) })
  mainWindow?.setAlwaysOnTop(Boolean(s.alwaysOnTop))
  ensureTray(Boolean(s.closeToTray))
}
ipcMain.handle('get-settings', () => ({ ...readSettings(), openAtLogin: app.getLoginItemSettings().openAtLogin }))
ipcMain.handle('set-settings', (_e, patch) => {
  const next = { ...readSettings(), ...patch }
  writeFileSync(settingsFile(), JSON.stringify(next, null, 2))
  applySettings(next)
  return next
})

async function healthy() {
  try {
    const res = await fetch(`${API}/health`, { signal: AbortSignal.timeout(800) })
    return res.ok
  } catch {
    return false
  }
}

function serverCommand() {
  if (app.isPackaged) {
    const bin = path.join(process.resourcesPath, 'bin', process.platform === 'win32' ? 'llmgw.exe' : 'llmgw')
    return { cmd: bin, args: ['serve', '--port', String(PORT)], cwd: path.dirname(bin) }
  }
  const bun = process.platform === 'win32' ? 'bun.exe' : 'bun'
  return { cmd: bun, args: [path.join(ROOT, 'packages', 'cli', 'src', 'index.ts'), 'serve', '--port', String(PORT)], cwd: ROOT }
}

async function ensureServer() {
  if (await healthy()) return
  const { cmd, args, cwd } = serverCommand()
  server = spawn(cmd, args, { cwd, stdio: 'ignore', windowsHide: true })
  server.on('error', (e) => {
    dialog.showErrorBox('LLM Gateway Switcher', `Could not start the llmgw server.\n\n${cmd}\n${e.message}`)
  })
  for (let i = 0; i < 50 && !(await healthy()); i++) await new Promise((r) => setTimeout(r, 150))
}

function serveStaticUi() {
  protocol.handle('app', (request) => {
    let p = decodeURIComponent(new URL(request.url).pathname)
    if (p === '/' || p === '') p = '/index.html'
    let file = path.normalize(path.join(UI_DIR, p))
    if (!file.startsWith(UI_DIR)) return new Response('Forbidden', { status: 403 })
    if (!existsSync(file) && existsSync(`${file}.html`)) file = `${file}.html`
    if (!existsSync(file)) file = path.join(UI_DIR, 'index.html')
    return net.fetch(pathToFileURL(file).toString())
  })
}

function createWindow() {
  const win = (mainWindow = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 900,
    minHeight: 600,
    title: 'LLM Gateway Switcher',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  }))
  win.setAlwaysOnTop(Boolean(readSettings().alwaysOnTop))
  // Close to tray: the window hides and the server keeps running until Quit from the tray menu.
  win.on('close', (e) => {
    if (!quitting && readSettings().closeToTray) {
      e.preventDefault()
      win.hide()
    }
  })
  win.on('closed', () => { mainWindow = null })
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  const devUrl = process.env.LLMGW_UI_URL
  win.loadURL(app.isPackaged || !devUrl ? 'app://ui/' : devUrl)
}

// Browser sign-in and "See plans" open the default browser. Only web pages, never file: or other schemes.
ipcMain.handle('open-external', async (_e, url) => {
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) return false
  await shell.openExternal(url)
  return true
})

ipcMain.handle('pick-folders', async (event) => {
  const win = BrowserWindow.fromWebContents(event.sender)
  const res = await dialog.showOpenDialog(win, {
    title: 'Choose project folders',
    buttonLabel: 'Add folders',
    properties: ['openDirectory', 'multiSelections'],
  })
  return res.canceled ? [] : res.filePaths
})

if (!app.requestSingleInstanceLock()) app.quit()
app.on('second-instance', showWindow)
app.on('before-quit', () => { quitting = true })

app.whenReady().then(async () => {
  serveStaticUi()
  applySettings(readSettings())
  await ensureServer()
  createWindow()
  app.on('activate', () => BrowserWindow.getAllWindows().length === 0 && createWindow())
})

app.on('window-all-closed', () => { if (!readSettings().closeToTray) app.quit() })
app.on('quit', () => server?.kill())
