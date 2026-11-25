// Starts the Next.js renderer, waits until it answers, then launches Electron.
import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const cwd = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const shell = process.platform === 'win32'
const UI = 'http://localhost:3457'

const web = spawn('bunx', ['next', 'dev', '-p', '3457'], { cwd, stdio: 'inherit', shell })

async function waitFor(url) {
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(url)).ok) return
    } catch {}
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new Error(`${url} did not start`)
}

await waitFor(UI)
const electron = spawn('bunx', ['electron', '.'], { cwd, stdio: 'inherit', shell, env: { ...process.env, LLMGW_UI_URL: UI } })

const stop = () => {
  web.kill()
  electron.kill()
  process.exit(0)
}
electron.on('exit', stop)
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
