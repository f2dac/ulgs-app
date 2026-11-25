// Compiles the llmgw CLI + server into standalone binaries (no Bun needed on the user's machine).
// Usage: bun scripts/build-server.ts win|mac|all
import { $ } from 'bun'
import { mkdirSync, rmSync } from 'node:fs'
import path from 'node:path'

const here = path.resolve(import.meta.dir, '..')
const entry = path.resolve(here, '..', 'cli', 'src', 'index.ts')
const which = process.argv[2] ?? 'all'

const jobs = [
  { os: 'win', target: 'bun-windows-x64', dir: 'bin-win', file: 'llmgw.exe' },
  { os: 'mac', target: 'bun-darwin-arm64', dir: 'bin-mac-arm64', file: 'llmgw' },
  { os: 'mac', target: 'bun-darwin-x64', dir: 'bin-mac-x64', file: 'llmgw' },
].filter((j) => which === 'all' || j.os === which)

for (const j of jobs) {
  const outDir = path.join(here, 'resources', j.dir)
  rmSync(outDir, { recursive: true, force: true })
  mkdirSync(outDir, { recursive: true })
  const out = path.join(outDir, j.file)
  console.log(`→ ${j.target}  ${path.relative(here, out)}`)
  await $`bun build ${entry} --compile --minify --target=${j.target} --outfile ${out}`.quiet()
}
