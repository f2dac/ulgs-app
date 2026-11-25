// Electron main process.
// Dev: loads the Next.js dev server and runs the CLI with Bun.
// Packaged: serves the static UI over app:// and runs the bundled llmgw binary.
const { app, BrowserWindow, dialog, ipcMain, net, protocol, shell } = require('electron')
const { spawn } = require('node:child_process')
const { existsSync } = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

const PORT = Number(process.env.LLMGW_PORT) || 3456
const API = `http://127.0.0.1:${PORT}`
const ROOT = path.resolve(__dirname, '..', '..', '..')
const UI_DIR = path.join(__dirname, '..', 'out')
process.env.LLMGW_API = API

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }])

let server = null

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
  const win = new BrowserWindow({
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
  })
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  const devUrl = process.env.LLMGW_UI_URL
  win.loadURL(app.isPackaged || !devUrl ? 'app://ui/' : devUrl)
}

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

app.whenReady().then(async () => {
  serveStaticUi()
  await ensureServer()
  createWindow()
  app.on('activate', () => BrowserWindow.getAllWindows().length === 0 && createWindow())
})

app.on('window-all-closed', () => app.quit())
app.on('quit', () => server?.kill())
