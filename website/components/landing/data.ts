export const PROVIDERS = [
  "LLMGateway", "OpenRouter", "Anthropic", "OpenAI", "Gemini", "GLM · Z.AI", "DeepSeek", "Qwen · Alibaba",
  "MiniMax", "Kimi · Moonshot", "Kimi Code", "NVIDIA build", "Groq", "Cerebras", "xAI · Grok", "Mistral",
  "Together AI", "Fireworks AI", "Atlas Cloud", "OpenAI Compatible", "Ollama", "LM Studio",
];

export const AGENTS = [
  "Claude Code", "Claude Desktop", "Claude for VS Code", "Codex CLI", "Gemini CLI", "Qwen Code", "OpenCode",
  "Kilo Code", "Crush", "Aider", "Goose", "Continue", "Cline", "Zed", "Copilot Chat", "Factory Droid",
  "Kimi Code CLI", "Mistral Vibe", "pi", "Cursor", "OpenHands",
];

export const ALIASES = [
  { alias: "Opus", color: "#ff5d7a", choices: ["kimi-k2", "glm-4.6", "deepseek-v3.2", "qwen3-coder-plus"] },
  { alias: "Sonnet", color: "#ffb547", choices: ["glm-4.6", "minimax-m2", "gemini-2.5-pro", "kimi-k2"] },
  { alias: "Haiku", color: "#3ef2c8", choices: ["gemini-2.5-flash", "glm-4.5-air", "qwen3-coder-flash", "llama3.3 · local"] },
  { alias: "Fable", color: "#8b7bff", choices: ["deepseek-reasoner", "kimi-k2-thinking", "qwen3-max", "gpt-oss-120b"] },
];
