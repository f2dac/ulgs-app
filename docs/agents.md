# Coding agents ที่ LLM Gateway Switcher รองรับ

ตรวจจากเอกสารทางการของแต่ละเจ้าเมื่อ 26 พ.ย. 2026 (ลิงก์ในคอลัมน์ Docs) แอปและคำสั่ง `llmgw agents` ใช้ข้อมูลชุดเดียวกันนี้จาก [agents.ts](../packages/core/src/agents.ts)

| # | Agent | ผู้พัฒนา | API ที่ใช้ | ระดับการรองรับ | ไฟล์ config บน Windows | ไฟล์ config บน macOS | ติดตั้ง (Windows / macOS) | Docs |
|---|---|---|---|---|---|---|---|---|
| 1 | Claude Code (CLI) | Anthropic | anthropic | อัตโนมัติ | `%USERPROFILE%\.claude\settings.json` | `~/.claude/settings.json` | `irm https://claude.ai/install.ps1 \| iex` / `curl -fsSL https://claude.ai/install.sh \| bash` | [docs](https://code.claude.com/docs/en/settings) |
| 2 | Claude Code for VS Code / JetBrains | Anthropic | anthropic | อัตโนมัติ | `%USERPROFILE%\.claude\settings.json` | `~/.claude/settings.json` | `code --install-extension anthropic.claude-code` / `code --install-extension anthropic.claude-code` | [docs](https://code.claude.com/docs/en/vs-code) |
| 3 | Codex CLI / Codex app | OpenAI | responses | อัตโนมัติ | `%USERPROFILE%\.codex\config.toml` | `~/.codex/config.toml` | `npm install -g @openai/codex` / `npm install -g @openai/codex` | [docs](https://learn.chatgpt.com/docs/config-file/config-reference) |
| 4 | Gemini CLI | Google | gemini | อัตโนมัติ | `%USERPROFILE%\.gemini\.env` | `~/.gemini/.env` | `npm install -g @google/gemini-cli` / `npm install -g @google/gemini-cli` | [docs](https://geminicli.com/docs/reference/configuration) |
| 5 | Qwen Code | Alibaba Qwen | openai, anthropic | อัตโนมัติ | `%USERPROFILE%\.qwen\settings.json` | `~/.qwen/settings.json` | `npm install -g @qwen-code/qwen-code` / `npm install -g @qwen-code/qwen-code` | [docs](https://qwenlm.github.io/qwen-code-docs/en/users/configuration/model-providers/) |
| 6 | OpenCode | SST / Anomaly | openai | อัตโนมัติ | `%USERPROFILE%\.config\opencode\opencode.json` | `~/.config/opencode/opencode.json` | `npm install -g opencode-ai` / `npm install -g opencode-ai` | [docs](https://opencode.ai/docs/providers/) |
| 7 | Kilo Code (CLI + VS Code) | Kilo | openai | อัตโนมัติ | `%USERPROFILE%\.config\kilo\kilo.jsonc` | `~/.config/kilo/kilo.jsonc` | `npm install -g @kilocode/cli` / `npm install -g @kilocode/cli` | [docs](https://kilo.ai/docs/code-with-ai/agents/custom-models) |
| 8 | Crush | Charm | openai, anthropic | อัตโนมัติ | `%USERPROFILE%\.config\crush\crushrc` | `~/.config/crush/crushrc` | `npm install -g @charmland/crush` / `npm install -g @charmland/crush` | [docs](https://github.com/charmbracelet/crush/blob/main/docs/config) |
| 9 | Aider | Aider | openai, anthropic | อัตโนมัติ | `%USERPROFILE%\.aider.conf.yml` | `~/.aider.conf.yml` | `python -m pip install -U aider-install; aider-install` / `python3 -m pip install -U aider-install && aider-install` | [docs](https://aider.chat/docs/config/aider_conf.html) |
| 10 | Goose | Block | openai | อัตโนมัติบางส่วน | `%APPDATA%\Block\goose\config\custom_providers\llmgw.json`<br>`%APPDATA%\Block\goose\config\config.yaml` | `~/.config/goose/custom_providers/llmgw.json`<br>`~/.config/goose/config.yaml` | - / `curl -fsSL https://github.com/aaif-goose/goose/releases/download/stable/download_cli.sh \| bash` | [docs](https://goose-docs.ai/docs/getting-started/providers) |
| 11 | Continue (VS Code / JetBrains / CLI) | Continue | openai, anthropic | อัตโนมัติ | `%USERPROFILE%\.continue\config.yaml` | `~/.continue/config.yaml` | `code --install-extension Continue.continue` / `code --install-extension Continue.continue` | [docs](https://docs.continue.dev/reference) |
| 12 | Cline (VS Code + CLI) | Cline | openai | ทำตามขั้นตอน | `%USERPROFILE%\.cline\data\settings\providers.json` | `~/.cline/data/settings/providers.json` | `npm install -g cline` / `npm install -g cline` | [docs](https://docs.cline.bot/provider-config/openai-compatible) |
| 13 | Zed | Zed Industries | openai | อัตโนมัติบางส่วน | `%APPDATA%\Zed\settings.json` | `~/.config/zed/settings.json` | `winget install --id ZedIndustries.Zed -e --accept-source-agreements --accept-package-agreements` / `brew install --cask zed` | [docs](https://zed.dev/docs/ai/use-api-access) |
| 14 | GitHub Copilot Chat (VS Code) | GitHub / Microsoft | openai, anthropic | อัตโนมัติบางส่วน | `%APPDATA%\Code\User\chatLanguageModels.json` | `~/Library/Application Support/Code/User/chatLanguageModels.json` | `code --install-extension GitHub.copilot-chat` / `code --install-extension GitHub.copilot-chat` | [docs](https://code.visualstudio.com/docs/copilot/customization/language-models) |
| 15 | Factory Droid | Factory | anthropic, openai | อัตโนมัติ | `%USERPROFILE%\.factory\settings.json` | `~/.factory/settings.json` | `irm https://app.factory.ai/cli/windows \| iex` / `curl -fsSL https://app.factory.ai/cli \| sh` | [docs](https://docs.factory.com/model-independence/byok) |
| 16 | Kimi Code CLI | Moonshot AI | openai, anthropic | อัตโนมัติ | `%USERPROFILE%\.kimi-code\config.toml` | `~/.kimi-code/config.toml` | `npm install -g @moonshot-ai/kimi-code` / `npm install -g @moonshot-ai/kimi-code` | [docs](https://moonshotai.github.io/kimi-code/en/configuration/config-files) |
| 17 | Mistral Vibe CLI | Mistral AI | openai | อัตโนมัติ | `%USERPROFILE%\.vibe\config.toml`<br>`%USERPROFILE%\.vibe\.env` | `~/.vibe/config.toml`<br>`~/.vibe/.env` | `uv tool install --python 3.14 mistral-vibe` / `curl -LsSf https://mistral.ai/vibe/install.sh \| bash` | [docs](https://docs.mistral.ai/vibe/code/cli/configuration) |
| 18 | pi coding agent | Earendil (badlogic) | openai | อัตโนมัติ | `%USERPROFILE%\.pi\agent\models.json` | `~/.pi/agent/models.json` | `npm install -g --ignore-scripts @earendil-works/pi-coding-agent` / `npm install -g --ignore-scripts @earendil-works/pi-coding-agent` | [docs](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/models.md) |
| 19 | Cursor | Anysphere | openai | ทำตามขั้นตอน | `%APPDATA%\Cursor\User\globalStorage\state.vscdb` | `~/Library/Application Support/Cursor/User/globalStorage/state.vscdb` | `winget install --id Anysphere.Cursor -e --accept-source-agreements --accept-package-agreements` / `brew install --cask cursor` | [docs](https://cursor.com/docs/settings/api-keys) |
| 20 | OpenHands | All Hands AI | openai | ทำตามขั้นตอน | `ตั้งค่าใน OpenHands (Settings → LLM)` | `ตั้งค่าใน OpenHands (Settings → LLM)` | - / https://docs.openhands.dev/ | [docs](https://docs.openhands.dev/openhands/usage/llms/llms) |

หมายเหตุ
- ระดับ **อัตโนมัติบางส่วน**: Goose และ Zed ไม่อ่าน API key จากไฟล์ config (ใช้ keychain) ส่วน Copilot Chat อาจถาม key ใน VS Code ครั้งแรก
- ระดับ **ทำตามขั้นตอน**: Cline, Cursor และ OpenHands เก็บ key ในฐานข้อมูลภายในของตัวเอง แอปจึงแสดงขั้นตอนพร้อม Base URL และชื่อ model ให้คัดลอก
- เมื่อกด Select หรือ Apply แอปจะสำรองไฟล์เดิมเป็น `<ไฟล์>.llmgw.bak` แก้เฉพาะส่วนที่แอปดูแล และปุ่ม Reset จะคืนค่าเดิม
- ตัวแปรที่ย้ายโฟลเดอร์ config ได้: CODEX_HOME, KIMI_CODE_HOME, VIBE_HOME, PI_CODING_AGENT_DIR, GOOSE_PATH_ROOT, XDG_CONFIG_HOME

## Claude Desktop (เพิ่ม 26 พ.ย. 2026)

| Agent | API | ระดับ | ไฟล์ที่ llmgw สร้าง | ที่ Claude Desktop เก็บ config | Docs |
|---|---|---|---|---|---|
| Claude Desktop (third-party inference) | anthropic (`/v1/messages`) | อัตโนมัติบางส่วน | Windows `%USERPROFILE%\.llmgw\claude-desktop\llmgw.json` + `llmgw.reg`<br>macOS `~/.llmgw/claude-desktop/llmgw.json` + `llmgw.mobileconfig` | Windows `%LOCALAPPDATA%\Claude-3p\configLibrary\`, policy `HKLM/HKCU\SOFTWARE\Policies\Claude`<br>macOS `~/Library/Application Support/Claude-3p/configLibrary/`, `/Library/Managed Preferences/com.anthropic.claudefordesktop.plist` | [gateway](https://claude.com/docs/third-party/claude-desktop/gateway) |

Claude Desktop ไม่อ่าน `ANTHROPIC_BASE_URL` หรือ `~/.claude/settings.json` llmgw จึงสร้างไฟล์ config แบบ gateway (`inferenceProvider`, `inferenceGatewayBaseUrl`, `inferenceGatewayApiKey`, `inferenceModels`, `disableDeploymentModeChooser`)

### ทำไมบัญชีฟรียังเจอ "out of free messages" (แก้ 27 พ.ย. 2026)

Claude Desktop มี 2 โหมด เลือกที่หน้า sign-in ([installation](https://claude.com/docs/third-party/claude-desktop/installation), [configuration](https://claude.com/docs/third-party/claude-desktop/configuration)):

- **Claude Desktop on 3P**: Chat, Cowork และ Code ส่งทุกคำขอไปที่ gateway ของเรา ไม่ต้องมีบัญชี Anthropic ไม่มีโควตาของ Claude.ai
- **ล็อกอิน Claude.ai**: เป็นแอปปกติ ใช้แผนและโควตาของบัญชีนั้น config third-party ถูกข้ามทั้งหมด บัญชีฟรีจึงเจอ "You are out of free messages" และหน้า Upgrade ซึ่ง llmgw เลี่ยงไม่ได้และไม่ควรเลี่ยง

เวอร์ชันก่อนสร้าง config ถูกต้องแต่ไม่ได้กันการล็อกอิน Claude.ai ตอนนี้ llmgw ตั้ง `disableDeploymentModeChooser = true` ซึ่งเป็นคีย์ทางการที่ปิดตัวเลือก Claude.ai ในหน้า sign-in ให้แอปเปิดในโหมด 3P เสมอ

ขั้นตอน:

1. กด Select / Apply ใน llmgw
2. Windows: ดับเบิลคลิก `%USERPROFILE%\.llmgw\claude-desktop\llmgw.reg` แล้วยืนยัน (เขียนที่ `HKCU\SOFTWARE\Policies\Claude`) / macOS: ติดตั้ง `llmgw.mobileconfig` ใน System Settings → Profiles
3. ปิด Claude Desktop ให้สนิท (รวมไอคอนใน system tray) แล้วเปิดใหม่ ถ้ายังเห็นแชท Claude.ai ให้ Log out ก่อน
4. ตรวจผล: Help → Troubleshooting → Generate Diagnostic Report ดู `deployment-mode.txt` และ `provider-status.txt`

ข้อควรรู้: ถ้ามีค่าใดๆ ใต้ `HKLM\SOFTWARE\Policies\Claude` แอปจะไม่อ่าน HKCU เลย, ค่า policy ทำให้หน้า Configure Third-Party Inference เป็นแบบอ่านอย่างเดียว, ถ้า provider เป็นแบบ OpenAI ต้องเปิด llmgw (proxy) ไว้ระหว่างใช้, ถ้าต้องการกลับไปใช้บัญชี Claude.ai ให้กด Reset ใน llmgw แล้วดับเบิลคลิก `llmgw-remove.reg` (macOS ลบโปรไฟล์) แล้วเปิดแอปใหม่
