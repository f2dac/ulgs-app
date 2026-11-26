// Runs the same Claude Code job once per model through LLMGateway and records the metrics.
// Usage: bun run.ts [concurrency=5] [model-substring...]
import { spawn } from 'node:child_process'
import { createWriteStream, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const HERE = import.meta.dir
const WORK = process.env.BENCH_WORK ?? 'C:/Development/test_dev/llmgw-bench'
const CLAUDE = process.env.CLAUDE_BIN ?? path.join(process.env.USERPROFILE ?? '', '.local', 'bin', 'claude.exe')
const TIMEOUT_MS = Number(process.env.BENCH_TIMEOUT_MIN ?? 25) * 60_000
const key = process.env.LLMGW_API_KEY
if (!key) throw new Error('LLMGW_API_KEY not set')

const [conc = '5', ...filters] = process.argv.slice(2)
const requested: string[] = JSON.parse(readFileSync(path.join(HERE, 'requested-models.json'), 'utf8'))
const canonical: string[] = JSON.parse(readFileSync(path.join(HERE, 'models.json'), 'utf8'))
const jobs = canonical
  .map((model, i) => ({ model, requested: requested[i]!, slug: model.replace(/[^a-z0-9.-]+/gi, '_') }))
  .filter((j) => !filters.length || filters.some((f) => j.model.includes(f)))
  // Resume: skip models that already finished, unless BENCH_FORCE=1.
  .filter((j) => process.env.BENCH_FORCE === '1' || !existsSync(path.join(HERE, 'runs', j.slug, 'result.json')))
const prompt = readFileSync(path.join(HERE, 'prompt.md'), 'utf8')
// LLMGateway rejects Claude Code's reasoning parameters for these ("does not support reasoning"), so they run with thinking off.
const NO_THINKING = new Set(['nemotron-3-ultra-550b', 'qwen3-coder-flash'])
// Second attempt for models that wrote the whole file in one reply and hit Claude Code's 32k output cap.
const BIG_OUTPUT = new Set((process.env.BENCH_BIG_OUTPUT ?? '').split(',').filter(Boolean))

async function runOne(job: (typeof jobs)[number]) {
  const dir = path.join(WORK, job.slug)
  const runDir = path.join(HERE, 'runs', job.slug)
  rmSync(dir, { recursive: true, force: true })
  rmSync(runDir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  mkdirSync(runDir, { recursive: true })
  const env: Record<string, string> = {
    ANTHROPIC_BASE_URL: 'https://api.llmgateway.io',
    ANTHROPIC_AUTH_TOKEN: key!,
    ANTHROPIC_MODEL: job.model,
    ANTHROPIC_DEFAULT_OPUS_MODEL: job.model,
    ANTHROPIC_DEFAULT_SONNET_MODEL: job.model,
    ANTHROPIC_DEFAULT_HAIKU_MODEL: job.model,
    ANTHROPIC_DEFAULT_FABLE_MODEL: job.model,
    ANTHROPIC_SMALL_FAST_MODEL: job.model,
    CLAUDE_CODE_SUBAGENT_MODEL: job.model,
    DISABLE_TELEMETRY: '1',
    DISABLE_ERROR_REPORTING: '1',
    ...(NO_THINKING.has(job.model) ? { MAX_THINKING_TOKENS: '0' } : {}),
    ...(BIG_OUTPUT.has(job.model) ? { CLAUDE_CODE_MAX_OUTPUT_TOKENS: '64000' } : {}),
  }
  const args = [
    '-p', prompt,
    '--model', job.model,
    '--output-format', 'stream-json', '--verbose',
    '--setting-sources', 'project',
    '--strict-mcp-config',
    '--settings', JSON.stringify({ env, ...(NO_THINKING.has(job.model) ? { alwaysThinkingEnabled: false } : {}) }),
    '--allowedTools', 'Write', 'Edit', 'Read', 'Glob', 'Grep', 'WebSearch', 'WebFetch', 'TodoWrite',
    '--disallowedTools', 'Bash', 'PowerShell',
    '--permission-mode', 'acceptEdits',
    '--no-session-persistence',
  ]
  const childEnv = { ...process.env, ...env }
  delete (childEnv as Record<string, unknown>).ANTHROPIC_API_KEY
  const started = Date.now()
  const out = createWriteStream(path.join(runDir, 'stream.jsonl'))
  const errOut = createWriteStream(path.join(runDir, 'stderr.txt'))
  const child = spawn(CLAUDE, args, { cwd: dir, env: childEnv, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  child.stdout.pipe(out)
  child.stderr.pipe(errOut)
  let timedOut = false
  const timer = setTimeout(() => { timedOut = true; child.kill() }, TIMEOUT_MS)
  const code: number = await new Promise((r) => child.on('close', (c) => r(c ?? -1)))
  clearTimeout(timer)
  await new Promise((r) => out.end(r))
  const wall = Date.now() - started

  const tools: Record<string, number> = {}
  let result: any = null
  const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }
  for (const line of readFileSync(path.join(runDir, 'stream.jsonl'), 'utf8').split('\n')) {
    if (!line.trim()) continue
    let m: any
    try { m = JSON.parse(line) } catch { continue }
    if (m.type === 'assistant') for (const c of m.message?.content ?? []) if (c.type === 'tool_use' || c.type === 'server_tool_use') tools[c.name] = (tools[c.name] ?? 0) + 1
    if (m.type === 'result') result = m
  }
  if (result?.usage) {
    usage.input = result.usage.input_tokens ?? 0
    usage.output = result.usage.output_tokens ?? 0
    usage.cacheRead = result.usage.cache_read_input_tokens ?? 0
    usage.cacheWrite = result.usage.cache_creation_input_tokens ?? 0
  }
  const summary = {
    model: job.model, requested: job.requested, slug: job.slug, dir,
    exitCode: code, timedOut, wallMs: wall,
    durationMs: result?.duration_ms ?? wall, apiMs: result?.duration_api_ms ?? null,
    turns: result?.num_turns ?? null, isError: result ? Boolean(result.is_error) : true,
    subtype: result?.subtype ?? null, resultText: String(result?.result ?? '').slice(0, 1500),
    tools, toolUses: Object.values(tools).reduce((a, b) => a + b, 0),
    usage, totalTokens: usage.input + usage.output + usage.cacheRead + usage.cacheWrite,
    claudeCodeCostUsd: result?.total_cost_usd ?? null,
    thinkingOff: NO_THINKING.has(job.model),
    maxOutput64k: BIG_OUTPUT.has(job.model),
    errorText: result?.is_error ? String(result?.result ?? '').slice(0, 300) : null,
    htmlExists: existsSync(path.join(dir, 'index.html')),
  }
  writeFileSync(path.join(runDir, 'result.json'), JSON.stringify(summary, null, 2))
  console.log(`${summary.isError || !summary.htmlExists ? 'FAIL' : 'done'}  ${job.model}  ${Math.round(wall / 1000)}s  turns=${summary.turns}  tok=${summary.totalTokens}  tools=${summary.toolUses}${timedOut ? '  TIMEOUT' : ''}`)
}

const queue = [...jobs]
await Promise.all(Array.from({ length: Number(conc) }, async () => { for (let j = queue.shift(); j; j = queue.shift()) await runOne(j) }))
console.log('all done')
