// Sends one tiny Anthropic Messages request per model through LLMGateway.
import { writeFileSync } from 'node:fs'
const key = process.env.LLMGW_API_KEY
if (!key) throw new Error('LLMGW_API_KEY not set')
const models: string[] = await Bun.file(new URL('./models.json', import.meta.url)).json()
const out = await Promise.all(models.map(async (model) => {
  const t = performance.now()
  try {
    const r = await fetch('https://api.llmgateway.io/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}`, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model, max_tokens: 16, messages: [{ role: 'user', content: 'Reply with OK' }] }),
      signal: AbortSignal.timeout(90_000),
    })
    const j: any = await r.json().catch(() => ({}))
    return { model, status: r.status, ms: Math.round(performance.now() - t), ok: r.ok, error: r.ok ? undefined : String(j?.error?.message ?? j?.message ?? '').slice(0, 160), text: j?.content?.[0]?.text?.slice(0, 30) }
  } catch (e) { return { model, status: 0, ms: Math.round(performance.now() - t), ok: false, error: String(e).slice(0, 120) } }
}))
writeFileSync(new URL('./probe.json', import.meta.url), JSON.stringify(out, null, 2))
for (const o of out) console.log(o.ok ? 'OK ' : 'ERR', o.status, String(o.ms).padStart(6), o.model, o.error ?? o.text ?? '')
