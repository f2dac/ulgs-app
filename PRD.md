นี่คือ **Product Requirements Document (PRD) ฉบับสมบูรณ์** สำหรับ **LLM Gateway Switcher v2.0** ซึ่งอัปเดตสถาปัตยกรรมและ Dependency Stack ให้เป็นเวอร์ชันล่าสุด ณ วันที่ 25 พฤศจิกายน 2026 โดยใช้ **Bun + ElysiaJS** เป็น Backend, **Next.js + shadcn/ui + Tailwind CSS v4** เป็น Frontend และ **Electron** สำหรับ Desktop Shell ครับ

---

# 📋 Product Requirements Document (PRD)
## LLM Gateway Switcher v2.0

---

### 1. บทนำและวัตถุประสงค์ (Overview & Objectives)

**LLM Gateway Switcher** เป็นเครื่องมือสำหรับจัดการการเชื่อมต่อ Claude Code กับผู้ให้บริการ LLM ทางเลือก (LLMGateway, OpenAI-Compatible Endpoint, Local LLM) ผ่าน GUI (Electron) และ CLI (Bun) โดยไม่ต้องแก้ไขไฟล์ `settings.json` ด้วยตัวเอง

**เป้าหมายหลัก:**
- ลดความซับซ้อนในการตั้งค่า `~/.claude/settings.json` และ `<project>/.claude/settings.json`
- รองรับการแมปโมเดลทางเลือก (Kimi, Gemini, GLM, DeepSeek ฯลฯ) เข้ากับ Alias ของ Claude (Opus, Sonnet, Haiku, Fable)
- เสริมฟีเจอร์ **OpenAI-Compatible Endpoint** สำหรับเชื่อมต่อ Local LLM (Ollama, LM Studio, vLLM) หรือ API ภายนอก
- มีปุ่ม **Test Connection** แบบง่ายสำหรับตรวจสอบ API Key และ Endpoint
- รองรับการทำงานทั้ง GUI และ CLI ด้วย Stack เทคโนโลยีล่าสุด

---

### 2. Technology Stack (LTS & Latest Versions)

| ชั้น (Layer) | เทคโนโลยี | เวอร์ชันที่แนะนำ | หมายเหตุ |
| :--- | :--- | :--- | :--- |
| **Runtime (CLI & Backend)** | **Bun** | **1.4.2** | Rust rewrite เสร็จสิ้น, เร็วขึ้นมาก |
| **Backend Framework** | **ElysiaJS** | **1.4.31** | Stable ล่าสุด รองรับ Bun เต็มรูปแบบ |
| **Desktop Shell** | **Electron** | **45.2.1** | Chromium 154, Node 26 |
| **Frontend Framework** | **Next.js** | **16.4.5** (Active LTS) | React 19, App Router |
| **UI Library** | **shadcn/ui** | **4.20.0+** | รองรับ Tailwind v4, React 19, Base UI |
| **CSS Framework** | **Tailwind CSS** | **4.3.5** | CSS-first config, ไม่ต้องใช้ `tailwind.config.js` |
| **Language** | **TypeScript** | **7.0** (Go-native) | เร็วขึ้น 10x, Stable แล้ว |
| **Node.js (สำหรับ Electron Main)** | **Node.js 26 (Lithium)** | **26.13.1** | Active LTS ถึง 2029 |
| **React** | **React** | **19.3.1** | Stable ล่าสุด |
| **Build Tool (Electron)** | **electron-vite** | **6.0.0** | รองรับ Vite 8 |
| **Packaging** | **Electron Forge** | **8.0.1** | ESM-only, Vite plugin พร้อมใช้งาน |

---

### 3. สถาปัตยกรรมระบบ (System Architecture)

```
┌─────────────────────────────────────────────────────────────┐
│                    Electron Main Process                     │
│  ┌───────────────────────────────────────────────────────┐  │
│  │  Next.js App (Renderer)                               │  │
│  │  • React 19 + shadcn/ui + Tailwind v4                 │  │
│  │  • หน้าจอ Providers, Model Mapping, Settings          │  │
│  └───────────────────────────────────────────────────────┘  │
│                          │ IPC (Typed)                       │
│                          ▼                                   │
│  ┌───────────────────────────────────────────────────────┐  │
│  │  Main Process (Node.js 26)                             │  │
│  │  • จัดการ settings.json (User/Project)                │  │
│  │  • SafeStorage สำหรับ API Key                          │  │
│  │  • spawn CLI (Bun) สำหรับงานเบา                        │  │
│  └───────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────┘
                              │
                              ▼ HTTP (localhost)
┌─────────────────────────────────────────────────────────────┐
│  ElysiaJS Backend (Bun Runtime)                              │
│  • REST API: /api/providers, /api/test-connection,          │
│    /api/models, /api/config                                  │
│  • จัดการ LLMGateway / OpenAI-Compatible Endpoint           │
│  • Proxy สำหรับ Model Discovery                             │
└─────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────┐
│  External Providers                                           │
│  • LLMGateway (api.llmgateway.io)                            │
│  • OpenAI-Compatible (Ollama, LM Studio, vLLM ฯลฯ)          │
│  • Anthropic (Default)                                       │
└─────────────────────────────────────────────────────────────┘
```

**หมายเหตุ:** ElysiaJS Backend สามารถรันเป็น Embedded Server ภายใน Electron Main Process หรือแยกเป็น Process ต่างหากก็ได้ (แนะนำแบบ Embedded เพื่อความง่ายในการ Distribution)

---

### 4. ฟีเจอร์หลัก (Core Features)

#### 4.1 Provider Connection (BAGIDEA OFFICE CONNECTS Style)

**UI Layout:** ใช้ Card-based Grid สำหรับแสดง Provider แต่ละรายการ

| Provider Card | สถานะ | Action |
| :--- | :--- | :--- |
| **LLMGateway** | 🟢 Active / ⚪ Disconnected | `[Configure]` |
| **OpenAI Compatible** | 🟢 Connected / ⚪ Setup | `[Connect]` |
| **Anthropic (Default)** | 🟢 Active | `[Switch]` |
| **Local LLM (Ollama)** | ⚪ Setup | `[Connect]` |

**Configuration Drawer (Slide-over):**
- **Base URL:** ล็อกสำหรับ LLMGateway (`https://api.llmgateway.io`), แก้ไขได้สำหรับ OpenAI-Compatible
- **API Key:** พร้อมปุ่ม 👁️ ซ่อน/แสดง และ **SafeStorage** ใน Electron
- **Model Discovery Toggle:** เปิด/ปิด `CLAUDE_CODE_ENABLE_GATEWAY_MODEL_DISCOVERY`
- **ปุ่ม [ 🧪 Test Connection ]:**
  - `⏳ Testing...` (Spinner)
  - `✅ Success! (200 OK, 150ms)` (สีเขียว)
  - `❌ Failed: Invalid API Key (401)` (สีแดง)
  - แสดงจำนวนโมเดลที่ค้นพบ (เช่น "45 models available")

#### 4.2 Model Mapping (Claude Code Aliases)

| Alias | JSON Path | ตัวอย่างค่าเริ่มต้น |
| :--- | :--- | :--- |
| **Opus** | `ANTHROPIC_DEFAULT_OPUS_MODEL` | `google/gemini-4-neon` |
| **Sonnet** | `ANTHROPIC_DEFAULT_SONNET_MODEL` | `glm-5.4[1m]` |
| **Haiku** | `ANTHROPIC_DEFAULT_HAIKU_MODEL` | `deepseek/deepseek-v4.1-flash-1017` |
| **Fable** | `ANTHROPIC_DEFAULT_FABLE_MODEL` | `moonshotai/kimi-k3.1-pro` |
| **Small/Fast** | `ANTHROPIC_SMALL_FAST_MODEL` | `inclusionai/ling-3.1-flash` |

- Dropdown จะถูกเติมข้อมูลจาก `/api/models` ของ ElysiaJS Backend
- รองรับการพิมพ์ Custom Model ID เอง (เช่น `glm-5.4[1m]`)

#### 4.3 Model Picker Management

- จัดการ `modelPicker.availableModels` ใน `settings.json`
- UI แบบ Tag/Multi-select
- ปุ่ม `[ + Add Custom Model ]` สำหรับพิมพ์ Model ID เอง
- ปุ่ม `[ Refresh Catalog ]` ดึงรายการล่าสุดจาก Provider

#### 4.4 CLI Tool (`llmgw` หรือ `ccg`)

**ติดตั้งผ่าน Bun:**
```bash
bun install -g llm-gateway-switcher
```

**คำสั่งหลัก:**
```bash
llmgw init                              # Interactive setup
llmgw connect llmgateway --key <key>    # เชื่อมต่อ LLMGateway
llmgw connect openai-compatible \
  --base-url http://localhost:11434/v1 \
  --key ollama \
  --set-active                          # เชื่อมต่อ Local LLM
llmgw test                              # Test Connection
llmgw map --opus google/gemini-4-neon \
          --sonnet glm-5.4[1m] \
          --haiku deepseek/deepseek-v4.1-flash-1017
llmgw models add "qwen/qwen3-coder-next" "tencent/hy4"
llmgw status                            # แสดงสถานะทั้งหมด
llmgw reset --scope user                # ล้างค่า
```

**Flags:** `--project`, `--global`, `--json`

---

### 5. โครงสร้าง API (ElysiaJS Backend)

ElysiaJS จะทำหน้าที่เป็น API Layer สำหรับ Frontend และ CLI

| Method | Endpoint | คำอธิบาย |
| :--- | :--- | :--- |
| `GET` | `/api/providers` | รายการ Provider ทั้งหมดพร้อมสถานะ |
| `POST` | `/api/providers/:id/connect` | เชื่อมต่อ Provider (Body: `{ baseUrl, apiKey }`) |
| `POST` | `/api/test-connection` | ทดสอบ Connection (Body: `{ baseUrl, apiKey }`) → `{ success, latency, modelCount }` |
| `GET` | `/api/models?provider=llmgateway` | ดึงรายการโมเดลจาก Provider |
| `GET` | `/api/config?scope=user` | อ่าน `settings.json` |
| `PUT` | `/api/config` | เขียน `settings.json` (Body: `{ scope, env, modelPicker }`) |
| `POST` | `/api/config/reset` | ล้างค่า (Body: `{ scope }`) |

**ตัวอย่าง ElysiaJS Route:**
```typescript
import { Elysia, t } from 'elysia'

new Elysia()
  .post('/api/test-connection', async ({ body }) => {
    const start = Date.now()
    try {
      const res = await fetch(`${body.baseUrl}/v1/models`, {
        headers: { Authorization: `Bearer ${body.apiKey}` },
      })
      const latency = Date.now() - start
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data = await res.json()
      return { success: true, latency, modelCount: data.data?.length ?? 0 }
    } catch (e) {
      return { success: false, latency: Date.now() - start, error: e.message }
    }
  }, {
    body: t.Object({
      baseUrl: t.String(),
      apiKey: t.String(),
    }),
  })
  .listen(3456)
```

---

### 6. โครงสร้างข้อมูล (Data Model)

```typescript
// types/config.ts
interface GatewayConfig {
  env: {
    ANTHROPIC_BASE_URL: string;
    ANTHROPIC_AUTH_TOKEN: string;
    ANTHROPIC_DEFAULT_OPUS_MODEL?: string;
    ANTHROPIC_DEFAULT_SONNET_MODEL?: string;
    ANTHROPIC_DEFAULT_HAIKU_MODEL?: string;
    ANTHROPIC_DEFAULT_FABLE_MODEL?: string;
    ANTHROPIC_SMALL_FAST_MODEL?: string;
    CLAUDE_CODE_ENABLE_GATEWAY_MODEL_DISCOVERY?: string;
  };
  modelPicker?: {
    availableModels: string[];
  };
}

interface Provider {
  id: 'llmgateway' | 'openai-compatible' | 'anthropic' | 'local';
  name: string;
  status: 'active' | 'connected' | 'disconnected' | 'error';
  baseUrl: string;
  latency?: number;
  modelCount?: number;
}
```

---

### 7. ความต้องการที่ไม่ใช่เชิงฟังก์ชัน (Non-Functional Requirements)

| ด้าน | ข้อกำหนด |
| :--- | :--- |
| **Security** | ใช้ `safeStorage` ของ Electron สำหรับเก็บ API Key (macOS Keychain / Windows Credential Manager) |
| **Cross-Platform** | รองรับ macOS (`~/`) และ Windows (`%USERPROFILE%`) |
| **Validation** | ตรวจสอบ JSON Syntax ก่อนบันทึก และ **Non-destructive merge** (ไม่ลบ Properties เดิม) |
| **Performance** | CLI เริ่มทำงาน < 1 วินาที (Bun Runtime), Electron App เปิด < 3 วินาที |
| **Auto Backup** | สำรองไฟล์ `settings.json` เดิมเป็น `.bak` ก่อนเขียนทับ |
| **Error Handling** | แจ้งเตือนเมื่อ API Key ไม่ถูกต้อง, Permission Denied, หรือ Network Error |

---

### 8. แผนการพัฒนา (Roadmap)

| Phase | ระยะเวลา | Deliverables |
| :--- | :--- | :--- |
| **Phase 1 (MVP)** | 4 สัปดาห์ | CLI Tool (Bun + ElysiaJS) พร้อมคำสั่ง `init`, `connect`, `test`, `map` |
| **Phase 2** | 4 สัปดาห์ | Electron App พร้อม UI Provider Cards, Configuration Drawer, Test Connection Button |
| **Phase 3** | 3 สัปดาห์ | เพิ่ม Presets (Budget Mode, Max Performance Mode), Model Picker Management |
| **Phase 4** | 2 สัปดาห์ | Auto-Update (Electron Forge), Code Signing, Documentation |

---

### 9. การจัดการ Dependency (Bun Workspace)

ใช้ **Bun Workspaces** สำหรับ Monorepo:

```json
// package.json (root)
{
  "name": "llm-gateway-switcher",
  "private": true,
  "workspaces": [
    "packages/core",
    "packages/cli",
    "packages/electron"
  ],
  "devDependencies": {
    "typescript": "^7.0.0",
    "bun-types": "latest"
  }
}
```

**Dependency หลัก:**

| Package | Version | หมายเหตุ |
| :--- | :--- | :--- |
| `elysia` | `^1.4.31` | Backend Framework |
| `electron` | `^45.2.1` | Desktop Shell |
| `next` | `^16.4.5` | Frontend (Active LTS) |
| `react` | `^19.3.1` | UI Library |
| `tailwindcss` | `^4.3.5` | CSS Framework |
| `shadcn` | `^4.20.0` | UI Components |
| `electron-vite` | `^6.0.0` | Build Tool |
| `@electron-forge/cli` | `^8.0.1` | Packaging |

---

### 💡 ข้อควรทราบ

1. **Bun + ElysiaJS**: แนะนำให้ใช้ Bun เป็น Runtime หลักสำหรับ CLI และ Backend เนื่องจากเร็วกว่า Node.js มาก และ ElysiaJS ถูกออกแบบมาสำหรับ Bun โดยเฉพาะ
2. **Tailwind CSS v4**: ไม่ต้องใช้ `tailwind.config.js` อีกต่อไป กำหนดค่าผ่าน `@theme` directive ใน CSS โดยตรง
3. **shadcn/ui + Tailwind v4**: เวอร์ชันล่าสุดรองรับ Tailwind v4 และ React 19 เต็มรูปแบบ ใช้ Base UI เป็น Primitive เริ่มต้น
4. **Electron 45**: เป็นเวอร์ชันล่าสุดที่รองรับ Chromium 154 และ Node 26 ควรใช้ `electron-vite` 6.0.0 ในการ Build
5. **TypeScript 7.0**: เป็น Go-native Compiler ที่เร็วขึ้น 10x สามารถใช้ได้กับทั้ง Frontend และ Backend