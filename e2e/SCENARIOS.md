# E2E scenarios — LLM Gateway Switcher 2.0 (installed Windows app)

Runs against the **installed** app (`%LOCALAPPDATA%\Programs\LLM Gateway Switcher\LLM Gateway Switcher.exe`),
driven with Playwright's Electron support. Automated scenarios live in [`tests/app.spec.ts`](tests/app.spec.ts).

Inputs:

| Variable | Meaning | Default |
| :--- | :--- | :--- |
| `LLMGW_API_KEY` | real LLMGateway key (read from env, never printed) | required for S3–S9 |
| `LLMGW_TARGET` | project folder that ends up switched to LLMGateway | `C:\Development\test_dev\3d-Cat-Walking-Website` |
| `LLMGW_APP` | path of the installed exe | the per-user install path above |

Run: `cd e2e && bun install && bun run test`

| ID | Feature | Steps | Expected |
| :--- | :--- | :--- | :--- |
| S0 | Install | Run `LLM-Gateway-Switcher-2.0.0-win-x64.exe /S` | Exit code 0, app in `%LOCALAPPDATA%\Programs`, desktop shortcut |
| S1 | Onboarding / first launch | Launch the app with no `~/.llmgw` | Window "LLM Gateway Switcher" opens, embedded server starts by itself, sidebar shows **Server and proxy running**, Providers page lists LLMGateway, OpenAI Compatible, Local LLM (Ollama), Anthropic (Default); LLMGateway is **Not set up** |
| S2 | Test Connection, bad key | LLMGateway → Connect → type a wrong key → Test Connection | Red **Failed:** message (401 / unauthorized) |
| S3 | Enter API key + Test Connection | Type the real key → show/hide toggle → Test Connection | Green **Success! (200 OK, N ms)** and **N models available** with N > 0; key field is a password field by default |
| S4 | Save provider | Save | Drawer closes, LLMGateway card shows **Connected**; `~/.llmgw/profiles.json` has the profile |
| S5 | Model mapping | Model Mapping → profile LLMGateway → set Opus, Sonnet, Haiku, Fable, Small/Fast from the live catalog → Save mapping | Button shows **Saved**, profile in `profiles.json` holds the new mapping |
| S6 | Model picker | Refresh Catalog; add a custom model ID; remove it again | Tag appears, then disappears |
| S7 | Add target folders | Targets → Add folders (native dialog answered by the test) with the target folder and a second scratch folder | Both rows appear, current gateway **Anthropic (default)** |
| S8 | Preview (dry run) | Tick the target folder → Switch to LLMGateway → Preview | **Would change** with the env keys listed; no file written |
| S9 | Switch gateway | Apply to selected | **Applied**; `<target>\.claude\settings.local.json` has `ANTHROPIC_BASE_URL=https://api.llmgateway.io`, `ANTHROPIC_AUTH_TOKEN`, every `ANTHROPIC_DEFAULT_*_MODEL` from S5; row shows **LLMGateway** |
| S10 | One broken folder never stops the others | Scratch folder gets an invalid `settings.local.json`; tick both → Apply | Target: **Already up to date**; scratch: **Failed**; the broken file is untouched |
| S11 | Remove a target | Trash icon on the scratch folder | Row disappears, folder is left on disk |
| S12 | Proof through Claude Code | In the target folder run `claude -p "Reply with the word PONG"`, then build the 3D cat site with `claude` | Answer comes back through LLMGateway (model ids from S5), no Anthropic login needed |

The user target (`~/.claude/settings.json`) is listed but never ticked, so the person's global Claude Code settings are not changed.

## Installer and uninstaller (`installer/installer-e2e.ps1`)

`powershell -ExecutionPolicy Bypass -File e2e\installer\installer-e2e.ps1` drives the real NSIS wizard with UI Automation and window
messages, then runs the app suite above against the freshly installed copy (`-SkipAppSuite` skips it). Installers are started
through `Win32_Process.Create`, so registry and AppData writes are real even when the script runs inside a packaged (MSIX) host
such as the Claude desktop app. Results: `results/installer/*.png` and `installer-report.json`.

| ID | Step | Expected |
| :--- | :--- | :--- |
| I1 | License page | **Next** disabled until **I accept the terms of the License Agreement** is ticked |
| I2 | Installation type | **Express install (recommended)** selected, folder box disabled; **Custom install (choose the folder)** enables it |
| I3 | Custom folder → **Install** | Files land in `<folder>\LLM Gateway Switcher` (the app always gets its own subfolder) |
| I4 | Finish page | **Run LLM Gateway Switcher** is ticked; **Finish** starts the app from the custom folder and its server answers `/health` |
| I5 | Apps & features | One per-user entry: name, Publisher **A.I. MACHINE CO., LTD.**, contact e-mail and phone, InstallLocation, icon |
| I6 | Shortcuts and exe | Desktop and Start-menu shortcuts; exe version info carries the company and product name |
| I7 | App suite | S1–S11 pass on the installed copy |
| I8 | Uninstall (UI) | Welcome → Next → asks whether to delete `~/.llmgw` (answered **No**) → Finish |
| I9 | Clean uninstall | Install folder, Apps & features entry, install registry key, shortcuts, `%APPDATA%\LLM Gateway Switcher` and any `llmgw` process are gone; `~/.llmgw` is kept |
| I10 | Silent reinstall | `/S` puts an Express install back in `%LOCALAPPDATA%\Programs` |

Uninstaller switches: `/S` (silent, keeps `~/.llmgw`), `/S /PURGE` (silent, also deletes `~/.llmgw`).

## Model benchmark (`bench/`)

Same job for every model in `bench/requested-models.json` (the models in the target project's `settings.local.json`).
LLMGateway coding plans reject the provider-prefixed ids, so the runs use the canonical ids in `bench/models.json`.

1. `bun bench/probe.ts`: one tiny request per model (`bench/probe.json`).
2. `bun bench/run.ts 6`: Claude Code `-p` with `bench/prompt.md` in `C:\Development\test_dev\llmgw-bench\<model>`, 6 at a time,
   25-minute limit. Records time, turns, tool uses, tokens (`bench/runs/<model>/result.json`). Resumes; `BENCH_FORCE=1` reruns.
3. `node bench/eval.mjs`: opens each `index.html` in Edge and checks 15 requirements by using the page (`eval.json`, `shots/`).
4. `node bench/report.mjs`: `results/llmgateway_3d_interactive_website_jobs_benchmarks.pdf` (and `.html`).

## Providers, Select and Agents (S12–S14, in `tests/app.spec.ts`)

| ID | Feature | Expected |
| :--- | :--- | :--- |
| S12 | API key links | Every provider card links to its own key page (22 links); LLMGateway → https://llmgateway.io/dashboard |
| S13 | Select + Agents | Agents page lists 20 agents with Windows and macOS config paths. With only Aider turned on, Select LLMGateway writes `~/.aider.conf.yml` (gateway `/v1` URL and key) and leaves Claude Code alone; Reset removes the file; switches are restored |
| S14 | Install button | Install Qwen Code shows a live log with the official command (`LLMGW_FAKE_INSTALL=1` prints it instead of installing) and ends with **Done** |

The agent catalog (paths per OS, install commands, docs) is in [`docs/agents.md`](../docs/agents.md).
