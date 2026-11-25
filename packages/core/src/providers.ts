import type { ProviderDef, ProviderId } from './types.ts'

export const PROVIDERS: ProviderDef[] = [
  {
    id: 'llmgateway',
    name: 'LLMGateway',
    description: 'Hosted gateway with an Anthropic-compatible API and 100+ models.',
    transport: 'anthropic-native',
    defaultBaseUrl: 'https://api.llmgateway.io',
    baseUrlLocked: true,
    needsApiKey: true,
  },
  {
    id: 'openai-compatible',
    name: 'OpenAI Compatible',
    description: 'Any /v1/chat/completions endpoint (vLLM, LM Studio, hosted APIs) through the local proxy.',
    transport: 'proxy',
    defaultBaseUrl: 'http://localhost:1234/v1',
    baseUrlLocked: false,
    needsApiKey: false,
  },
  {
    id: 'local',
    name: 'Local LLM (Ollama)',
    description: 'Ollama on this machine through the local proxy.',
    transport: 'proxy',
    defaultBaseUrl: 'http://localhost:11434/v1',
    baseUrlLocked: false,
    needsApiKey: false,
  },
  {
    id: 'anthropic',
    name: 'Anthropic (Default)',
    description: 'Stock Claude Code. Switching here removes every gateway override.',
    transport: 'default',
    defaultBaseUrl: 'https://api.anthropic.com',
    baseUrlLocked: true,
    needsApiKey: false,
  },
]

export function getProvider(id: string): ProviderDef {
  const p = PROVIDERS.find((x) => x.id === id)
  if (!p) throw new Error(`Unknown provider "${id}". Use one of: ${PROVIDERS.map((x) => x.id).join(', ')}`)
  return p
}

export function isProviderId(id: string): id is ProviderId {
  return PROVIDERS.some((x) => x.id === id)
}
