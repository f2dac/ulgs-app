// Install jobs: run an agent's official install command and keep its output for the app to show live.
import { spawn } from 'node:child_process'
import path from 'node:path'
import { getAgent, installCommand } from '@llmgw/core'

export interface Job {
  id: string
  agentId: string
  name: string
  command: string
  lines: string[]
  done: boolean
  exitCode: number | null
  startedAt: string
  endedAt?: string
}

const jobs = new Map<string, Job>()
const MAX_LINES = 5000
let seq = 0

function shell(command: string): { cmd: string; args: string[] } {
  if (process.platform === 'win32') {
    const ps = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    return { cmd: ps, args: ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', command] }
  }
  // A login shell picks up the PATH that Homebrew, nvm and friends set up.
  return { cmd: '/bin/bash', args: ['-lc', command] }
}

export function startInstall(agentId: string): Job {
  const agent = getAgent(agentId)
  const command = installCommand(agentId)
  if (!command) throw new Error(`${agent.name} has no install command for this OS. Use its download page instead.`)
  const running = [...jobs.values()].find((j) => j.agentId === agentId && !j.done)
  if (running) return running
  const job: Job = { id: `job-${Date.now()}-${++seq}`, agentId, name: agent.name, command, lines: [], done: false, exitCode: null, startedAt: new Date().toISOString() }
  jobs.set(job.id, job)
  const push = (text: string) => {
    for (const line of text.split(/\r?\n|\r/)) {
      if (line.trim() === '') continue
      job.lines.push(line)
    }
    if (job.lines.length > MAX_LINES) job.lines.splice(0, job.lines.length - MAX_LINES)
  }
  push(`$ ${command}`)
  const { cmd, args } = shell(command)
  try {
    const child = spawn(cmd, args, { windowsHide: true, env: { ...process.env, CI: '1', NO_COLOR: '1', npm_config_yes: 'true' } })
    child.stdout.on('data', (d) => push(String(d)))
    child.stderr.on('data', (d) => push(String(d)))
    child.on('error', (e) => {
      push(`Could not start the installer: ${e.message}`)
      job.done = true
      job.exitCode = -1
      job.endedAt = new Date().toISOString()
    })
    child.on('close', (code) => {
      job.exitCode = code ?? -1
      job.done = true
      job.endedAt = new Date().toISOString()
      push(code === 0 ? `✔ ${agent.name} installed (exit 0)` : `✖ exit code ${code}`)
    })
  } catch (e) {
    push(`Could not start the installer: ${(e as Error).message}`)
    job.done = true
    job.exitCode = -1
  }
  return job
}

/** A job's output from line `since` on, so the app can poll for new lines only. */
export function readJob(id: string, since = 0) {
  const job = jobs.get(id)
  if (!job) return null
  const { lines, ...rest } = job
  return { ...rest, total: lines.length, lines: lines.slice(since) }
}

export function listJobs() {
  return [...jobs.values()].map(({ lines, ...rest }) => ({ ...rest, total: lines.length })).reverse()
}
