Here is a comprehensive `README.md` for the **LLM Gateway Switcher** project. It is written in English, formatted for GitHub, and includes all the architectural decisions, features, and tech stack we discussed.

---

# 🚀 LLM Gateway Switcher

[![Bun](https://img.shields.io/badge/Bun-1.4.2-black)](https://bun.sh)
[![Electron](https://img.shields.io/badge/Electron-45.2.1-blue)](https://www.electronjs.org/)
[![Next.js](https://img.shields.io/badge/Next.js-16.4.5-black)](https://nextjs.org/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_v4-4.3.5-38B2AC)](https://tailwindcss.com/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

**LLM Gateway Switcher** is a powerful GUI (Electron) and CLI (Bun) tool designed to seamlessly manage Claude Code's connections with alternative LLM providers (LLMGateway, OpenAI-Compatible Endpoints, Local LLMs). 

Stop manually editing `settings.json` files. Switch your Claude Code backend to Kimi, Gemini, GLM, DeepSeek, or local models via Ollama in seconds—without writing a single line of JSON.

---

## ✨ Key Features

*   **🎨 BAGIDEA-Style UI:** A clean, card-based "Office Connects" menu to visually manage your providers (LLMGateway, OpenAI-Compatible, Anthropic Default, Local LLM).
*   **🧪 Easy Test Connection:** A dedicated test button that pings the endpoint, validates your API key, measures latency, and fetches available models *before* you apply any changes.
*   **🎯 Model Picker Curation:** Select exactly which models you want to appear in Claude Code's `/model` menu. You can curate your list visually before hitting "Switch."
*   **🔌 OpenAI-Compatible Support:** Connect to custom endpoints like Ollama, LM Studio, or vLLM (`http://localhost:11434/v1`) alongside official gateways.
*   **⚡ Blazing Fast CLI:** Built on Bun and ElysiaJS, the CLI executes in milliseconds, making it perfect for automated scripts and CI/CD.
*   **🛡️ Safe Storage & Non-Destructive:** API keys are stored securely in OS-native keychains (via Electron `safeStorage`). Existing `settings.json` properties are always preserved.

---

## 🛠️ Tech Stack

This project uses the absolute latest LTS and stable releases (as of late 2026):

*   **Runtime:** Bun `v1.4.2`
*   **Backend API:** ElysiaJS `v1.4.31`
*   **Desktop Shell:** Electron `v45.2.1`
*   **Frontend:** Next.js `v16.4.5` (App Router) & React `v19.3.1`
*   **UI Components:** shadcn/ui `v4.20.0` (Base UI)
*   **Styling:** Tailwind CSS `v4.3.5` (CSS-first config)
*   **Language:** TypeScript `v7.0` (Go-native)

---

## 📦 Installation

### 1. CLI Tool (For Developers)
Install the CLI globally using Bun:
```bash
bun install -g llm-gateway-switcher
```

### 2. Desktop App (For GUI Users)
Download the latest `.dmg` (macOS) or `.exe` (Windows) from the [Releases](https://github.com/yourusername/llm-gateway-switcher/releases) page.

---

## 🚀 Quick Start

### Using the CLI
Initialize the configuration interactively:
```bash
llmgw init
```

Connect to **LLMGateway**:
```bash
llmgw connect llmgateway --key llmgtwy_YOUR_API_KEY
```

Connect to a **Local LLM (Ollama)**:
```bash
llmgw connect openai-compatible \
  --base-url http://localhost:11434/v1 \
  --key ollama \
  --set-active
```

Test your connection:
```bash
llmgw test
# Output: ✅ Connection successful! (200 OK, 120ms) - 45 models available.
```

Map Claude Aliases to alternative models:
```bash
llmgw map --opus google/gemini-4-neon \
          --sonnet glm-5.4[1m] \
          --haiku deepseek/deepseek-v4.1-flash-1017
```

### Using the Desktop GUI
1. Open the app and navigate to the **Providers** tab.
2. Click **[Configure]** on the **LLMGateway** card.
3. Paste your API Key and click **[ 🧪 Test Connection ]**.
4. Once the green `✅ Success!` badge appears, browse the automatically fetched model list.
5. Check the boxes next to the models you want in Claude Code's `/model` menu.
6. Map your selected models to **Opus, Sonnet, Haiku, Fable**, and **Small/Fast**.
7. Click **[ Save & Apply ]**. Restart Claude Code to see your new models!

---

## ⚙️ How It Works

LLM Gateway Switcher non-destructively merges your settings into:
*   **User Level:** `~/.claude/settings.json`
*   **Project Level:** `<project-root>/.claude/settings.json`

It maps the UI fields directly to Claude Code's environment variables:

| UI Field | JSON Path |
| :--- | :--- |
| **API Key** | `env.ANTHROPIC_AUTH_TOKEN` |
| **Base URL** | `env.ANTHROPIC_BASE_URL` |
| **Opus Model** | `env.ANTHROPIC_DEFAULT_OPUS_MODEL` |
| **Sonnet Model** | `env.ANTHROPIC_DEFAULT_SONNET_MODEL` |
| **Haiku Model** | `env.ANTHROPIC_DEFAULT_HAIKU_MODEL` |
| **Fable Model** | `env.ANTHROPIC_DEFAULT_FABLE_MODEL` |
| **Small/Fast** | `env.ANTHROPIC_SMALL_FAST_MODEL` |
| **Menu Models** | `modelPicker.availableModels` (Array) |

---

## 💻 Development

This project is structured as a **Bun Monorepo**.

```bash
# Clone the repository
git clone https://github.com/yourusername/llm-gateway-switcher.git
cd llm-gateway-switcher

# Install dependencies for all workspaces
bun install

# Run the CLI locally
bun run --filter cli dev

# Run the Next.js frontend locally
bun run --filter web dev

# Run the Electron app (Requires web server to be running or uses electron-vite)
bun run --filter electron dev
```

### Workspace Structure
*   `packages/core`: Shared logic (settings.json parsing, safe merge, provider fetch).
*   `packages/cli`: Bun-based CLI application.
*   `packages/web`: Next.js frontend (Renderer process for Electron).
*   `packages/electron`: Electron Main process and IPC bridge.

---

## 🤝 Contributing
Contributions are welcome! Please open an issue or submit a Pull Request if you have ideas for new providers, UI improvements, or bug fixes.

## 📄 License
This project is licensed under the MIT License.
