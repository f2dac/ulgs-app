/**
 * Translation between the Anthropic Messages API (what Claude Code speaks)
 * and the OpenAI Chat Completions API (what Ollama, LM Studio, vLLM and most gateways speak).
 */

type Json = Record<string, any>

function textOf(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .map((b: Json) => (b?.type === 'text' ? String(b.text ?? '') : b?.type === 'image' ? '[image]' : ''))
    .filter(Boolean)
    .join('\n')
}

/** Claude Code appends context-window hints like "[1m]" that upstream models do not know. */
export function cleanModel(model: string): string {
  return model.replace(/\[[^\]]*\]$/, '')
}

export function toOpenAIRequest(body: Json): Json {
  const messages: Json[] = []
  const system = textOf(body.system)
  if (system) messages.push({ role: 'system', content: system })

  for (const m of (body.messages ?? []) as Json[]) {
    if (typeof m.content === 'string') {
      messages.push({ role: m.role, content: m.content })
      continue
    }
    const blocks: Json[] = Array.isArray(m.content) ? m.content : []
    if (m.role === 'assistant') {
      const text = blocks.filter((b) => b.type === 'text').map((b) => b.text).join('')
      const calls = blocks
        .filter((b) => b.type === 'tool_use')
        .map((b) => ({ id: b.id, type: 'function', function: { name: b.name, arguments: JSON.stringify(b.input ?? {}) } }))
      if (!text && !calls.length) continue
      const msg: Json = { role: 'assistant', content: text || null }
      if (calls.length) msg.tool_calls = calls
      messages.push(msg)
      continue
    }
    // user turn: tool results must directly follow the assistant tool calls, so emit them first
    for (const b of blocks.filter((x) => x.type === 'tool_result')) {
      const text = textOf(b.content)
      messages.push({ role: 'tool', tool_call_id: b.tool_use_id, content: b.is_error ? `Error: ${text}` : text })
    }
    const parts: Json[] = []
    for (const b of blocks) {
      if (b.type === 'text') parts.push({ type: 'text', text: b.text })
      else if (b.type === 'image' && b.source?.type === 'base64') {
        parts.push({ type: 'image_url', image_url: { url: `data:${b.source.media_type};base64,${b.source.data}` } })
      } else if (b.type === 'image' && b.source?.type === 'url') {
        parts.push({ type: 'image_url', image_url: { url: b.source.url } })
      }
    }
    if (parts.length) {
      const onlyText = parts.every((p) => p.type === 'text')
      messages.push({ role: 'user', content: onlyText ? parts.map((p) => p.text).join('\n') : parts })
    }
  }

  const out: Json = { model: cleanModel(String(body.model ?? '')), messages }
  if (body.max_tokens != null) out.max_tokens = body.max_tokens
  if (body.temperature != null) out.temperature = body.temperature
  if (body.top_p != null) out.top_p = body.top_p
  if (body.stop_sequences?.length) out.stop = body.stop_sequences
  if (body.stream) {
    out.stream = true
    out.stream_options = { include_usage: true }
  }
  const tools = ((body.tools ?? []) as Json[])
    .filter((t) => t.name && t.input_schema)
    .map((t) => ({ type: 'function', function: { name: t.name, description: t.description ?? '', parameters: t.input_schema } }))
  if (tools.length) {
    out.tools = tools
    const tc = body.tool_choice
    if (tc?.type === 'any') out.tool_choice = 'required'
    else if (tc?.type === 'tool') out.tool_choice = { type: 'function', function: { name: tc.name } }
    else if (tc?.type === 'none') out.tool_choice = 'none'
  }
  return out
}

function stopReason(finish: string | null | undefined): string {
  if (finish === 'length') return 'max_tokens'
  if (finish === 'tool_calls' || finish === 'function_call') return 'tool_use'
  return 'end_turn'
}

function parseArgs(raw: unknown): Json {
  if (raw && typeof raw === 'object') return raw as Json
  try {
    const v = JSON.parse(String(raw || '{}'))
    return v && typeof v === 'object' ? v : {}
  } catch {
    return {}
  }
}

const newId = (p: string) => `${p}_${crypto.randomUUID().replace(/-/g, '').slice(0, 24)}`

export function toAnthropicResponse(res: Json, model: string): Json {
  const choice = res.choices?.[0] ?? {}
  const msg = choice.message ?? {}
  const content: Json[] = []
  if (typeof msg.content === 'string' && msg.content) content.push({ type: 'text', text: msg.content })
  for (const c of (msg.tool_calls ?? []) as Json[]) {
    content.push({ type: 'tool_use', id: c.id || newId('toolu'), name: c.function?.name, input: parseArgs(c.function?.arguments) })
  }
  if (!content.length) content.push({ type: 'text', text: '' })
  return {
    id: newId('msg'),
    type: 'message',
    role: 'assistant',
    model,
    content,
    stop_reason: msg.tool_calls?.length ? 'tool_use' : stopReason(choice.finish_reason),
    stop_sequence: null,
    usage: { input_tokens: res.usage?.prompt_tokens ?? 0, output_tokens: res.usage?.completion_tokens ?? 0 },
  }
}

export function anthropicError(status: number, message: string): Json {
  const type =
    status === 401 ? 'authentication_error'
    : status === 403 ? 'permission_error'
    : status === 404 ? 'not_found_error'
    : status === 429 ? 'rate_limit_error'
    : status === 400 ? 'invalid_request_error'
    : status === 529 || status === 503 ? 'overloaded_error'
    : 'api_error'
  return { type: 'error', error: { type, message } }
}

/** Rough token estimate for count_tokens (about four characters per token). */
export function estimateTokens(body: Json): number {
  return Math.ceil(JSON.stringify([body.system ?? '', body.messages ?? [], body.tools ?? []]).length / 4)
}

/**
 * Stateful converter: feed it OpenAI stream chunks, get Anthropic SSE events back.
 * Text and each tool call become their own content block, opened and closed in order.
 */
export class StreamConverter {
  private started = false
  private index = -1
  private open: 'text' | 'tool' | null = null
  private toolBlock = new Map<number, number>()
  private currentTool = -1
  private finish: string | null = null
  private sawTool = false
  private usage = { input_tokens: 0, output_tokens: 0 }
  private done = false

  constructor(private model: string) {}

  private ev(type: string, data: Json): string {
    return `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`
  }

  private start(): string {
    if (this.started) return ''
    this.started = true
    return (
      this.ev('message_start', {
        message: {
          id: newId('msg'),
          type: 'message',
          role: 'assistant',
          model: this.model,
          content: [],
          stop_reason: null,
          stop_sequence: null,
          usage: { input_tokens: 0, output_tokens: 0 },
        },
      }) + this.ev('ping', {})
    )
  }

  private close(): string {
    if (!this.open) return ''
    this.open = null
    return this.ev('content_block_stop', { index: this.index })
  }

  push(chunk: Json): string {
    let out = this.start()
    if (chunk.usage) {
      this.usage = {
        input_tokens: chunk.usage.prompt_tokens ?? this.usage.input_tokens,
        output_tokens: chunk.usage.completion_tokens ?? this.usage.output_tokens,
      }
    }
    const choice = chunk.choices?.[0]
    if (!choice) return out
    const delta: Json = choice.delta ?? {}

    if (typeof delta.content === 'string' && delta.content) {
      if (this.open !== 'text') {
        out += this.close()
        this.index++
        this.open = 'text'
        out += this.ev('content_block_start', { index: this.index, content_block: { type: 'text', text: '' } })
      }
      out += this.ev('content_block_delta', { index: this.index, delta: { type: 'text_delta', text: delta.content } })
    }

    for (const tc of (delta.tool_calls ?? []) as Json[]) {
      const i: number = tc.index ?? 0
      if (!this.toolBlock.has(i)) {
        out += this.close()
        this.index++
        this.toolBlock.set(i, this.index)
        this.currentTool = i
        this.open = 'tool'
        this.sawTool = true
        out += this.ev('content_block_start', {
          index: this.index,
          content_block: { type: 'tool_use', id: tc.id || newId('toolu'), name: tc.function?.name ?? '', input: {} },
        })
      }
      const args = tc.function?.arguments
      // a delta for a tool block that is no longer the open one cannot be represented; providers send them in order
      if (typeof args === 'string' && args && this.currentTool === i && this.open === 'tool') {
        out += this.ev('content_block_delta', { index: this.index, delta: { type: 'input_json_delta', partial_json: args } })
      }
    }

    if (choice.finish_reason) this.finish = choice.finish_reason
    return out
  }

  end(): string {
    if (this.done) return ''
    this.done = true
    let out = this.start()
    out += this.close()
    out += this.ev('message_delta', {
      delta: { stop_reason: this.sawTool ? 'tool_use' : stopReason(this.finish), stop_sequence: null },
      usage: { output_tokens: this.usage.output_tokens, input_tokens: this.usage.input_tokens },
    })
    out += this.ev('message_stop', {})
    return out
  }

  error(message: string): string {
    this.done = true
    return this.ev('error', { error: { type: 'api_error', message } })
  }
}

/** Turn an OpenAI SSE byte stream into an Anthropic SSE byte stream. */
export function convertStream(upstream: ReadableStream<Uint8Array>, model: string): ReadableStream<Uint8Array> {
  const conv = new StreamConverter(model)
  const enc = new TextEncoder()
  const dec = new TextDecoder()
  const reader = upstream.getReader()
  let buf = ''
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read()
        if (done) {
          controller.enqueue(enc.encode(conv.end()))
          controller.close()
          return
        }
        buf += dec.decode(value, { stream: true })
        let out = ''
        let nl: number
        while ((nl = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, nl).trim()
          buf = buf.slice(nl + 1)
          if (!line.startsWith('data:')) continue
          const data = line.slice(5).trim()
          if (data === '[DONE]') {
            out += conv.end()
            continue
          }
          try {
            out += conv.push(JSON.parse(data))
          } catch {
            // ignore keep-alives and partial garbage
          }
        }
        if (out) controller.enqueue(enc.encode(out))
      } catch (e) {
        controller.enqueue(enc.encode(conv.error(`Upstream stream failed: ${(e as Error).message}`)))
        controller.close()
      }
    },
    cancel() {
      reader.cancel().catch(() => {})
    },
  })
}
