import { _electron as electron, expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";

// Scenarios: ../SCENARIOS.md. Runs against the installed Windows app.
const APP = process.env.LLMGW_APP ?? path.join(process.env.LOCALAPPDATA ?? "", "Programs", "LLM Gateway Switcher", "LLM Gateway Switcher.exe");
const KEY = process.env.LLMGW_API_KEY ?? "";
const TARGET = process.env.LLMGW_TARGET ?? "C:\\Development\\test_dev\\3d-Cat-Walking-Website";
const SCRATCH = path.join(tmpdir(), "llmgw-e2e-broken");
// Models from the 3d-Cat-Walking-Website settings.local.json (bench/requested-models.json). LLMGateway coding plans
// reject provider-prefixed ids ("Direct provider routing is not available on coding plans"), so the app is
// tested with the canonical ids in bench/models.json, which every one of these answered on 2026-11-26.
const MODELS: string[] = JSON.parse(readFileSync(path.resolve("bench", "models.json"), "utf8"));
// Alias -> model id, mirroring that settings file. Override with LLMGW_MAPPING='{"opus":"…",…}'.
const MAPPING: Record<string, string> = JSON.parse(
  process.env.LLMGW_MAPPING ??
    JSON.stringify({ opus: "kimi-k3.1-pro", sonnet: "glm-5.3-flash", haiku: "deepseek-v4.1-flash-1017", fable: "gemini-4-neon", smallFast: "ling-3.1-flash" }),
);
const LLMGW_DIR = path.join(homedir(), ".llmgw");

test.describe.configure({ mode: "serial" });

let app: ElectronApplication;
let page: Page;

test.beforeAll(async () => {
  expect(existsSync(APP), `installed app at ${APP}`).toBe(true);
  // S10 fixture: a folder whose settings file is not valid JSON.
  rmSync(SCRATCH, { recursive: true, force: true });
  mkdirSync(path.join(SCRATCH, ".claude"), { recursive: true });
  writeFileSync(path.join(SCRATCH, ".claude", "settings.local.json"), "{ not json");
  mkdirSync(TARGET, { recursive: true });

  // LLMGW_FAKE_INSTALL: the Install buttons print the official command instead of installing software during the test.
  app = await electron.launch({ executablePath: APP, args: [], timeout: 60_000, env: { ...process.env, LLMGW_FAKE_INSTALL: "1" } as Record<string, string> });
  // Answer the native "Add folders" dialog from the main process.
  await app.evaluate(({ dialog }, paths) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: paths })) as typeof dialog.showOpenDialog;
  }, [TARGET, SCRATCH]);
  page = await app.firstWindow();
});

test.afterAll(async () => {
  await app?.close();
  rmSync(SCRATCH, { recursive: true, force: true });
});

const drawer = () => page.getByRole("dialog");
const card = (name: string) => page.locator("div.flex.flex-col", { has: page.getByText(name, { exact: true }) }).first();

test("S1 first launch starts the server and shows every provider", async () => {
  await expect(page).toHaveTitle(/LLM Gateway Switcher/);
  await expect(page.getByText("Server and proxy running")).toBeVisible({ timeout: 30_000 });
  for (const name of ["LLMGateway", "GLM · Z.AI", "DeepSeek", "Kimi · Moonshot", "OpenAI", "Gemini", "OpenRouter", "Groq", "OpenAI Compatible", "Local LLM (Ollama)", "LM Studio", "Anthropic (Default)"]) {
    await expect(page.getByText(name, { exact: true }).first()).toBeVisible();
  }
  await page.screenshot({ path: "results/s1-first-launch.png" });
});

test("S2 Test Connection with a wrong key fails clearly", async () => {
  await card("LLMGateway").getByRole("button", { name: /Connect|Configure/ }).click();
  await expect(drawer()).toBeVisible();
  await page.locator("#apiKey").fill("llmgtwy_wrong_key_for_e2e");
  await page.getByRole("button", { name: "Test Connection" }).click();
  await expect(page.getByText(/^Failed:/)).toBeVisible({ timeout: 30_000 });
  await page.screenshot({ path: "results/s2-bad-key.png" });
});

test("S3 real API key passes Test Connection", async () => {
  test.skip(!KEY, "LLMGW_API_KEY not set");
  const input = page.locator("#apiKey");
  await expect(input).toHaveAttribute("type", "password");
  await input.fill(KEY);
  await page.getByRole("button", { name: "Show API key" }).click();
  await expect(input).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: "Hide API key" }).click();
  await page.getByRole("button", { name: "Test Connection" }).click();
  await expect(page.getByText(/^Success! \(200 OK, \d+ms\)/)).toBeVisible({ timeout: 30_000 });
  const models = await page.getByText(/models available/).innerText();
  expect(Number(models.match(/\d+/)?.[0])).toBeGreaterThan(0);
  await page.screenshot({ path: "results/s3-test-connection.png" });
});

test("S4 Save marks LLMGateway as connected", async () => {
  test.skip(!KEY, "LLMGW_API_KEY not set");
  await drawer().getByRole("button", { name: "Save", exact: true }).click();
  await expect(drawer()).toBeHidden();
  await expect(card("LLMGateway").getByText(/Connected|Active/)).toBeVisible();
  await expect(card("LLMGateway").getByText(/Key saved \(encrypted\)/)).toBeVisible();
  // The key is stored encrypted: neither state file holds it in plain text.
  expect(readFileSync(path.join(LLMGW_DIR, "profiles.json"), "utf8")).not.toContain(KEY);
  const secrets = JSON.parse(readFileSync(path.join(LLMGW_DIR, "secrets.json"), "utf8"));
  expect(secrets.keys.llmgateway).toMatch(/^v1:/);
  expect(JSON.stringify(secrets)).not.toContain(KEY);
  expect(readFileSync(path.join(LLMGW_DIR, "secret.key"), "utf8")).toMatch(/^dpapi:/);
});

test("S4b Remove key falls back to LLMGW_API_KEY, then saving restores it", async () => {
  test.skip(!KEY, "LLMGW_API_KEY not set");
  await card("LLMGateway").getByRole("button", { name: "Configure" }).click();
  await drawer().getByRole("button", { name: "Remove key" }).click();
  await expect(drawer()).toBeHidden();
  await expect(card("LLMGateway").getByText("Key from LLMGW_API_KEY")).toBeVisible();
  await card("LLMGateway").getByRole("button", { name: "Configure" }).click();
  await expect(page.locator("#keyStatus")).toContainText("LLMGW_API_KEY");
  await page.locator("#apiKey").fill(KEY);
  await drawer().getByRole("button", { name: "Save", exact: true }).click();
  await expect(drawer()).toBeHidden();
  await expect(card("LLMGateway").getByText(/Key saved \(encrypted\)/)).toBeVisible();
  await page.screenshot({ path: "results/s4b-key-status.png" });
});

test("S5 model mapping saves every alias", async () => {
  test.skip(!KEY, "LLMGW_API_KEY not set");
  await page.getByRole("button", { name: "Model Mapping" }).click();
  await page.getByLabel("Profile").selectOption({ label: "LLMGateway" });
  for (const [alias, model] of Object.entries(MAPPING)) await page.locator(`#m-${alias}`).fill(model);
  await page.getByRole("button", { name: "Save mapping" }).click();
  await expect(page.getByRole("button", { name: "Saved" })).toBeVisible();
  await page.screenshot({ path: "results/s5-mapping.png" });
});

test("S5b model picker holds the 30 benchmark models", async () => {
  test.skip(!KEY, "LLMGW_API_KEY not set");
  const input = page.getByRole("combobox", { name: "Model ID to add" });
  for (const id of MODELS) {
    if (await page.getByRole("button", { name: `Remove ${id}`, exact: true }).count()) continue;
    await input.fill(id);
    await page.getByRole("button", { name: "Add Custom Model" }).click();
  }
  for (const id of MODELS) await expect(page.getByRole("button", { name: `Remove ${id}`, exact: true })).toBeVisible();
  // On a re-run the picker already holds every model, so there is nothing new to save.
  const save = page.getByRole("button", { name: "Save mapping" });
  if (await save.count()) await save.click();
  await expect(page.getByRole("button", { name: "Saved" })).toBeVisible();
  await page.screenshot({ path: "results/s5b-picker.png", fullPage: true });
});

test("S6 model picker: refresh catalog, add and remove a custom model", async () => {
  test.skip(!KEY, "LLMGW_API_KEY not set");
  await page.getByRole("button", { name: "Refresh Catalog" }).click();
  const id = "e2e/custom-model-check";
  await page.getByRole("combobox", { name: "Model ID to add" }).fill(id);
  await page.getByRole("button", { name: "Add Custom Model" }).click();
  await expect(page.getByRole("button", { name: `Remove ${id}`, exact: true })).toBeVisible();
  await page.getByRole("button", { name: `Remove ${id}`, exact: true }).click();
  await expect(page.getByRole("button", { name: `Remove ${id}`, exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Save mapping" }).click();
  await expect(page.getByRole("button", { name: "Saved" })).toBeVisible();
});

const targetLabel = path.basename(TARGET);
const scratchLabel = path.basename(SCRATCH);
const row = (label: string) => page.locator("li", { has: page.getByLabel(`Select ${label}`) });

test("S7 add target folders through the folder picker", async () => {
  await page.getByRole("button", { name: "Targets" }).click();
  await page.getByRole("button", { name: "Add folders" }).click();
  await expect(row(targetLabel)).toBeVisible();
  await expect(row(scratchLabel)).toBeVisible();
  await expect(row(scratchLabel).getByText("Unreadable settings file")).toBeVisible();
  await page.screenshot({ path: "results/s7-targets.png" });
});

test("S8 preview shows the changes and writes nothing", async () => {
  test.skip(!KEY, "LLMGW_API_KEY not set");
  const file = path.join(TARGET, ".claude", "settings.local.json");
  const before = existsSync(file) ? readFileSync(file, "utf8") : null;
  // Newly added folders come pre-selected; switch only the target folder first.
  await page.getByLabel(`Select ${scratchLabel}`).uncheck();
  await page.getByLabel(`Select ${targetLabel}`).check();
  await expect(page.getByLabel("Select User (~/.claude)")).not.toBeChecked();
  await page.locator("#sw-profile").selectOption({ label: "LLMGateway" });
  await page.getByRole("button", { name: "Preview" }).click();
  await expect(page.getByText(/Would change|Already up to date/).first()).toBeVisible();
  expect(existsSync(file) ? readFileSync(file, "utf8") : null).toBe(before);
});

test("S9 Apply switches the project folder to LLMGateway", async () => {
  test.skip(!KEY, "LLMGW_API_KEY not set");
  await page.getByRole("button", { name: /Apply to 1 selected/ }).click();
  await expect(page.getByText(/^(Applied|Already up to date)$/).first()).toBeVisible();
  const s = JSON.parse(readFileSync(path.join(TARGET, ".claude", "settings.local.json"), "utf8"));
  expect(s.env.ANTHROPIC_BASE_URL).toBe("https://api.llmgateway.io");
  expect(s.env.ANTHROPIC_AUTH_TOKEN).toBe(KEY);
  expect(s.modelPicker.availableModels).toEqual(expect.arrayContaining(MODELS));
  for (const [alias, model] of Object.entries(MAPPING)) {
    const env = { opus: "ANTHROPIC_DEFAULT_OPUS_MODEL", sonnet: "ANTHROPIC_DEFAULT_SONNET_MODEL", haiku: "ANTHROPIC_DEFAULT_HAIKU_MODEL", fable: "ANTHROPIC_DEFAULT_FABLE_MODEL", smallFast: "ANTHROPIC_SMALL_FAST_MODEL" }[alias]!;
    expect(s.env[env]).toBe(model);
  }
  await expect(row(targetLabel).getByText("LLMGateway")).toBeVisible();
  await page.screenshot({ path: "results/s9-applied.png" });
});

test("S9b every mapped model answers through LLMGateway", async () => {
  test.skip(!KEY, "LLMGW_API_KEY not set");
  for (const model of new Set(Object.values(MAPPING))) {
    const r = await fetch("https://api.llmgateway.io/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${KEY}`, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model, max_tokens: 16, messages: [{ role: "user", content: "Reply with OK" }] }),
    });
    expect(r.status, `${model} answers`).toBe(200);
  }
});

test("S10 a broken folder fails alone and is left untouched", async () => {
  test.skip(!KEY, "LLMGW_API_KEY not set");
  await page.getByLabel(`Select ${scratchLabel}`).check();
  await page.getByRole("button", { name: /Apply to 2 selected/ }).click();
  await expect(page.getByText("Failed", { exact: true })).toBeVisible();
  await expect(page.getByText("Already up to date", { exact: true })).toBeVisible();
  expect(readFileSync(path.join(SCRATCH, ".claude", "settings.local.json"), "utf8")).toBe("{ not json");
  await page.screenshot({ path: "results/s10-isolation.png" });
});

test("S11 remove a target from the list", async () => {
  await page.getByRole("button", { name: `Remove ${scratchLabel} from the list` }).click();
  await expect(row(scratchLabel)).toHaveCount(0);
  await expect(row(targetLabel)).toBeVisible();
  expect(existsSync(SCRATCH)).toBe(true);
});

test("S12 every provider links to its own API key page", async () => {
  await page.getByRole("button", { name: "Providers", exact: true }).click();
  const link = card("LLMGateway").getByRole("link", { name: /Get an API key/ });
  await expect(link).toHaveAttribute("href", "https://llmgateway.io/dashboard");
  expect(await page.getByRole("link", { name: /Get an API key|Get the server|Anthropic Console/ }).count()).toBe(22);
});

const agentRow = (id: string) => page.locator(`[data-agent="${id}"]`);
const AIDER = path.join(homedir(), ".aider.conf.yml");

test("S13 Agents: 20 agents with their config paths; Select switches only the agents that are on", async () => {
  test.skip(!KEY, "LLMGW_API_KEY not set");
  test.skip(existsSync(AIDER), "~/.aider.conf.yml already exists; not touching it");
  await page.getByRole("button", { name: "Agents", exact: true }).click();
  await expect(page.locator("[data-agent]")).toHaveCount(21);
  await expect(agentRow("codex").getByText(String.raw`%USERPROFILE%\.codex\config.toml`)).toBeVisible();
  await expect(agentRow("codex").getByText("macOS: ~/.codex/config.toml")).toBeVisible();
  // Only Aider follows the provider in this test, so the person's own Claude Code settings stay as they are.
  const claude = page.locator("#agent-claude-code");
  const claudeWasOn = (await claude.getAttribute("aria-checked")) === "true";
  if (claudeWasOn) await claude.click();
  await page.locator("#agent-aider").click();
  await expect(page.locator("#agent-aider")).toHaveAttribute("aria-checked", "true");

  await page.getByRole("button", { name: "Providers", exact: true }).click();
  const select = page.getByRole("button", { name: "Select LLMGateway" });
  if (await select.isEnabled()) await select.click();
  else {
    await page.getByRole("button", { name: "Agents", exact: true }).click();
    await page.getByRole("button", { name: /Apply to \d+ agents?/ }).click();
  }
  await expect(page.getByRole("status").getByText("Aider")).toBeVisible();
  // Shown on both pages: the Select result card and the Agents header.
  await expect(page.getByText(/Active provider:\s*LLMGateway/)).toBeVisible();
  const aider = readFileSync(AIDER, "utf8");
  expect(aider).toContain("openai-api-base: https://api.llmgateway.io/v1");
  expect(aider).toContain(`openai-api-key: ${KEY}`);
  await page.screenshot({ path: "results/s13-select.png" });

  await page.getByRole("button", { name: "Agents", exact: true }).click();
  await page.getByRole("button", { name: "Reset Aider" }).click();
  await expect(page.getByRole("status").getByText("Reset to default")).toBeVisible();
  expect(existsSync(AIDER)).toBe(false);
  await page.locator("#agent-aider").click();
  if (claudeWasOn) await page.locator("#agent-claude-code").click();
  await expect(page.locator("#agent-claude-code")).toHaveAttribute("aria-checked", String(claudeWasOn));
  await page.screenshot({ path: "results/s13-agents.png" });
});

test("S14 Install button shows the install log live", async () => {
  await page.getByRole("button", { name: "Agents", exact: true }).click();
  await page.getByRole("button", { name: "Install Qwen Code" }).click();
  const log = page.getByTestId("install-log");
  await expect(log).toContainText("npm install -g @qwen-code/qwen-code", { timeout: 30_000 });
  await expect(log).toContainText("simulated install");
  await expect(page.getByLabel("Install log").getByText("Done")).toBeVisible({ timeout: 30_000 });
  await page.screenshot({ path: "results/s14-install-log.png" });
});

test("S15 Settings: appearance and always on top take effect, then go back", async () => {
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("radio", { name: "Dark" }).click();
  // Playwright pins the page color scheme, so check what Electron was told.
  await expect.poll(() => app.evaluate(({ nativeTheme }) => nativeTheme.themeSource + ":" + nativeTheme.shouldUseDarkColors)).toBe("dark:true");
  await page.getByRole("radio", { name: "Light" }).click();
  await expect.poll(() => app.evaluate(({ nativeTheme }) => nativeTheme.themeSource + ":" + nativeTheme.shouldUseDarkColors)).toBe("light:false");
  await page.screenshot({ path: "results/s15-settings.png" });
  await page.getByRole("radio", { name: "System" }).click();
  await page.locator("#set-alwaysOnTop").click();
  await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.isAlwaysOnTop())).toBe(true);
  await page.locator("#set-alwaysOnTop").click();
  await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.isAlwaysOnTop())).toBe(false);
});

test("S16 Model Mapping dropdown lists models even when a value is set", async () => {
  test.skip(!KEY, "LLMGW_API_KEY not set");
  await page.getByRole("button", { name: "Model Mapping", exact: true }).click();
  await page.getByRole("button", { name: "Show models for Opus" }).click();
  const list = page.getByRole("listbox");
  await expect(list).toBeVisible();
  expect(await list.getByRole("option").count()).toBeGreaterThan(5);
  await page.screenshot({ path: "results/s16-dropdown.png" });
  await page.keyboard.press("Escape");
});
