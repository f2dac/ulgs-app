# LLM Gateway Switcher

[![Bun](https://img.shields.io/badge/Bun-1.4.5-black)](https://bun.sh)
[![Electron](https://img.shields.io/badge/Electron-45.5.0-blue)](https://www.electronjs.org/)
[![Next.js](https://img.shields.io/badge/Next.js-16.4.6-black)](https://nextjs.org/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind-4.3.5-38B2AC)](https://tailwindcss.com/)

**Version 2.1.0** · by **A.I. MACHINE CO., LTD.**

Point Claude Code, Claude Desktop and 19 other coding agents at any LLM provider (LLMGateway, DeepSeek, Kimi, GLM, Qwen, OpenAI, Gemini, OpenRouter, local Ollama or LM Studio) from one desktop app or CLI. No hand-editing of `settings.json`, `config.toml` or environment variables.

---

## Features

- **22 providers.** Gateways (LLMGateway), Anthropic-compatible APIs (Z.AI GLM, DeepSeek, Qwen, MiniMax, Kimi/Moonshot, Kimi Code), OpenAI-compatible APIs through the built-in proxy (OpenAI, Gemini, OpenRouter, NVIDIA, Groq, Cerebras, xAI, Mistral, Together, Fireworks, Atlas Cloud, any `/v1/chat/completions` endpoint), local models (Ollama, LM Studio) and stock Anthropic. Each card links to the provider's own API key page.
- **API keys saved in the app.** Paste a key and press Save. Keys are encrypted with AES-256-GCM, and on Windows the master key is protected by DPAPI for your account. Nothing goes into git. Environment variables such as `LLMGW_API_KEY` still work as a fallback.
- **Test Connection.** Checks the key and the endpoint, shows latency and how many models are available.
- **Select the active provider.** One click switches every agent you turned on.
- **21 coding agents** (Agents page): Claude Code (CLI and VS Code/JetBrains), Claude Desktop, Codex, Gemini CLI, Qwen Code, OpenCode, Kilo Code, Crush, Aider, Goose, Continue, Cline, Zed, GitHub Copilot Chat, Factory Droid, Kimi Code, Mistral Vibe, pi, Cursor and OpenHands. Each one shows whether it is installed and where its config lives on Windows and macOS, and has Apply and Reset buttons. Agents that aren't installed have an **Install** button that runs the vendor's official command and shows a live log. Full table: [docs/agents.md](docs/agents.md).
- **Safe edits.** Only the keys the app manages are changed. The original file is backed up as `<file>.llmgw.bak`, and Reset puts back the values that were replaced.
- **Model Mapping.** Map Opus, Sonnet, Haiku, Fable and Small/Fast to any model, and choose which models appear in Claude Code's `/model` picker.
- **Targets.** Switch many project folders at once (`.claude/settings.local.json`), with a dry-run preview.
- **Settings.** Dark, Light or System appearance, Run on startup, Always on top, Close to tray.

## Download and install

Installers are built by GitHub Actions ([Build installers](.github/workflows/release.yml)). Download them from the run's **Artifacts**.

| OS | File | Notes |
| :--- | :--- | :--- |
| Windows 10/11 (x64) | `LLM-Gateway-Switcher-2.1.0-win-x64.exe` | Wizard: accept the license, choose Express or Custom (pick a folder), Install, then Finish with "Run". Installs per user with no admin rights. Uninstall from Settings → Apps; it removes the app, shortcuts and its entry, and asks before deleting your saved profiles and keys. |
| macOS Apple chip | `LLM-Gateway-Switcher-2.1.0-mac-arm64.dmg` | Drag to Applications. Not signed yet: the first time, right-click the app → Open. |
| macOS Intel | `LLM-Gateway-Switcher-2.1.0-mac-x64.dmg` | Same as above. |

Silent install on Windows: `LLM-Gateway-Switcher-2.1.0-win-x64.exe /S`. Silent uninstall: `"Uninstall LLM Gateway Switcher.exe" /S` (add `/PURGE` to also delete `~/.llmgw`).

## Quick start (desktop app)

1. **Providers**: press **Get an API key** on a card, then **Connect**, paste the key, **Test Connection**, **Save**.
2. **Agents**: turn on the agents that should follow the provider. Claude Code is on by default.
3. **Providers**: press **Select** on the provider you want to use. Every agent that is on switches to it.
4. Restart the agent (for example start a new `claude` session).

Claude Desktop does not read Claude Code's settings. For it, Apply creates a gateway config in `~/.llmgw/claude-desktop/` (`.json`, `.reg`, `.mobileconfig`). Double-click `llmgw.reg` (Windows) or install `llmgw.mobileconfig` (macOS), then quit and reopen Claude Desktop. Your models are used only in Claude Desktop's third-party mode: if you sign in with a Claude.ai account, the app uses that account's plan and limits instead (a free account shows "out of free messages"). The config sets `disableDeploymentModeChooser` so the app always opens in third-party mode; run `llmgw-remove.reg` after Reset to undo it. Details: [docs/agents.md](docs/agents.md#claude-desktop-เพิ่ม-26-พย-2026).

## CLI

```bash
llmgw connect llmgateway --key llmgtwy_...   # save a provider (key stored encrypted)
llmgw test llmgateway                        # check key and endpoint
llmgw map --profile llmgateway --opus kimi-k3.1-pro --sonnet glm-5.3 --haiku deepseek-v4.1-flash-1017
llmgw agents                                 # 21 agents, installed or not, config paths
llmgw agents enable codex aider              # choose which agents follow the active provider
llmgw select llmgateway                      # make it active: every enabled agent switches
llmgw agents install codex                   # run the official install command
llmgw agents reset aider                     # remove what llmgw wrote
llmgw switch llmgateway --targets all        # switch registered project folders
llmgw serve                                  # API + Anthropic↔OpenAI proxy on 127.0.0.1:3456
```

On LLMGateway coding plans, use the canonical model ids (`kimi-k3.1-pro`). Provider-prefixed ids such as `alibaba/kimi-k3.1-pro:ap-tokyo` are rejected.

## Where things are stored

| What | Where |
| :--- | :--- |
| Profiles, targets, active provider, agent switches | `~/.llmgw/` (`profiles.json`, `targets.json`, `active.json`, `agents.json`) |
| API keys (encrypted) | `~/.llmgw/secrets.json` and `~/.llmgw/secret.key` (DPAPI-wrapped on Windows) |
| Claude Code (user) | `~/.claude/settings.json` (`env.ANTHROPIC_*`, `modelPicker.availableModels`) |
| Claude Code (project) | `<project>/.claude/settings.local.json` (or `settings.json` with `--shared`) |
| Other agents | See [docs/agents.md](docs/agents.md) |

## Development

Bun monorepo:

- `packages/core`: providers, profiles, encrypted key store, agent catalog and file editors
- `packages/server`: Elysia API, Anthropic Messages ↔ OpenAI Chat Completions proxy, install jobs
- `packages/cli`: the `llmgw` CLI (compiled into the desktop app)
- `packages/desktop`: Electron + Next.js + shadcn UI, NSIS/DMG packaging
- `e2e`: Playwright tests for the installed app, the installer E2E (`installer/installer-e2e.ps1`) and the model benchmark (`bench/`)

```bash
bun install
bun test                                   # unit tests
bun run desktop                            # Electron in dev mode
cd packages/desktop && bun run dist:win    # Windows installer → release/windows/
cd packages/desktop && bun run dist:mac    # macOS DMGs (run on macOS) → release/macos/
cd e2e && bun run test                     # app E2E against the installed app
```

## Publisher

A.I. MACHINE CO., LTD. (บริษัท เอ.ไอ. แมชชีน จำกัด) · 41/14 ม.12 ต.ลำลูกกา อ.ลำลูกกา จ.ปทุมธานี 12150 · 095-361-4264, 086-260-7999 · sale@aimachine.biz
