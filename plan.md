# plan.md — LLM Gateway Switcher v2.0 (Demo Build)

- **เดโม:** เที่ยงคืนวันพุธ 25 พ.ย. 2026 (Asia/Bangkok)
- **อ้างอิง:** `PRD.md` + ข้อกำหนดที่ปรับเพิ่มด้านล่าง
- **Repo:** `C:\Development\Universal-LLM-Gateway-Switcher` (เริ่มจากว่าง)

---

## 1. ข้อกำหนดที่ปรับเพิ่มจาก PRD

### R1. Multi-Target Switch (ใหม่)
ผู้ใช้เลือก **โฟลเดอร์โปรเจกต์ปลายทางได้หลายโฟลเดอร์** แล้วสลับ gateway ให้ทั้งชุดในคำสั่งเดียว

- **Target** = ที่ที่จะเขียนค่า มี 2 ชนิด: `user` (`~/.claude/settings.json`) และ `project` (โฟลเดอร์ที่ผู้ใช้เลือก)
- **Target Registry** เก็บรายการโฟลเดอร์ที่ผู้ใช้เพิ่มไว้ที่ `~/.llmgw/targets.json` ใช้ร่วมกันระหว่าง CLI และ GUI
- **Profile** = ชุดค่า gateway ที่ตั้งชื่อได้ (provider + base URL + model mapping + `availableModels`) เก็บที่ `~/.llmgw/profiles.json`
- **Bulk Switch** = นำ Profile หนึ่งไปเขียนลง Target ที่ติ๊กเลือกทั้งหมด แล้วรายงานผลรายโฟลเดอร์ (สำเร็จ / ข้าม / ผิดพลาด พร้อมเหตุผล) โฟลเดอร์หนึ่งพังต้องไม่หยุดโฟลเดอร์อื่น
- รองรับ `--dry-run` แสดง diff ก่อนเขียนจริง และสำรอง `.bak` ทุกไฟล์ก่อนเขียน
- GUI: หน้า **Targets** มีปุ่มเลือกโฟลเดอร์ (เลือกได้หลายโฟลเดอร์พร้อมกัน), รายการแบบ checkbox, แสดง gateway ปัจจุบันของแต่ละโฟลเดอร์, ปุ่ม `Apply to selected`

### R2. Proxy แปลงโปรโตคอล (ยืนยันแล้ว)
Elysia ทำหน้าที่แปลง Anthropic Messages ↔ OpenAI Chat Completions สำหรับ endpoint แบบ OpenAI-Compatible (Ollama, LM Studio, vLLM) ส่วน LLMGateway ชี้ตรงได้เลยเพราะรองรับรูปแบบ Anthropic อยู่แล้ว

### R3. เวอร์ชันที่ pin (ตรวจกับ npm และ nodejs.org วันที่ 25 พ.ย. 2026)

| แพ็กเกจ | เวอร์ชัน |
| :--- | :--- |
| bun | 1.4.5 |
| elysia | 2.0.0-rc.5 (2.0 ยังไม่มี stable, สำรอง: 1.4.32) |
| electron | 45.5.0 |
| next | 16.4.6 |
| react / react-dom | 19.3.1 |
| tailwindcss | 4.3.5 |
| shadcn | 4.23.0 |
| typescript | 7.0.2 |
| electron-vite | 6.0.0 |
| vite | 8.3.8 |
| @electron-forge/cli | 8.0.1 (ไม่ใช้ในรอบเดโม) |
| Node.js (Electron main) | 26.13.1 LTS |

### ข้อที่ต้องตัดสินใจ (ผมเลือกค่าเริ่มต้นไว้แล้ว แก้ได้)
- **D1. ไฟล์ปลายทางของ project target:** ค่าเริ่มต้นเขียนลง `<project>/.claude/settings.local.json` เพราะ `settings.json` ของโปรเจกต์มักถูก commit เข้า git และจะทำให้ API key หลุด ใช้ `--shared` เมื่ออยากเขียนลง `settings.json` ตาม PRD
- **D2. Elysia 2.0 RC:** ใช้ rc.5 ถ้าเจอบั๊กที่แก้ไม่ได้ใน 20 นาที ถอยไป 1.4.32

---

## 2. โครงสร้าง Repo

```
packages/
  core/      # settings I/O, targets, profiles, providers, switch engine (ไม่มี dependency ฝั่ง UI)
  server/    # Elysia: REST API + proxy
  cli/       # llmgw
  desktop/   # Electron + Next.js (renderer)
```

---

## 3. งานย่อย (Atomic Tasks)

แต่ละงานทำจบได้ในตัวเอง มีเกณฑ์ผ่านชัดเจน และระบุงานที่ต้องเสร็จก่อน งานที่อยู่คนละ Track และไม่ขึ้นต่อกันทำขนานกันได้

### Track A — Core (`packages/core`)

| ID | งาน | ต้องเสร็จก่อน | เกณฑ์ผ่าน | นาที |
| :--- | :--- | :--- | :--- | :--- |
| A1 | Scaffold Bun workspace, `tsconfig`, pin เวอร์ชันตาม R3 | – | `bun install` และ `bun test` รันผ่าน | 15 |
| A2 | Types: `GatewayConfig`, `Provider`, `Target`, `Profile`, `SwitchResult` | A1 | compile ผ่าน | 10 |
| A3 | Path resolver: user scope และ project scope บน Windows และ macOS, เลือก `settings.local.json` หรือ `settings.json` | A2 | unit test ครบทั้ง 2 OS | 15 |
| A4 | Settings I/O: อ่าน, ตรวจ JSON, merge แบบไม่ทำลายค่าเดิม, สำรอง `.bak`, เขียนแบบ atomic | A3 | test: key อื่นในไฟล์ยังอยู่ครบ, ไฟล์ JSON เสียไม่ถูกเขียนทับ | 25 |
| A5 | Target Registry: add / remove / list, กันซ้ำ, ตรวจว่าโฟลเดอร์มีจริง | A3 | test ผ่าน | 15 |
| A6 | Profile store: CRUD + profile ตั้งต้นจากตัวอย่าง `settings.json` ของ LLMGateway | A2 | test ผ่าน | 15 |
| A7 | Provider client: test connection (`/v1/models`, latency, จำนวนโมเดล, แยก 401 / network error) และ list models | A2 | test ด้วย mock server | 20 |
| A8 | **Switch engine:** apply profile → หลาย target, dry-run diff, ผลรายตัว, ไม่หยุดเมื่อบางตัวพัง; และ reset | A4, A5, A6 | test: 3 targets โดย 1 ตัวพัง ได้ผล 2 สำเร็จ 1 ผิดพลาด | 25 |

### Track B — Server (`packages/server`)

| ID | งาน | ต้องเสร็จก่อน | เกณฑ์ผ่าน | นาที |
| :--- | :--- | :--- | :--- | :--- |
| B1 | Elysia app + health + bind เฉพาะ `127.0.0.1:3456` | A1 | `GET /health` ตอบ 200 | 10 |
| B2 | REST: `/api/providers`, `/api/test-connection`, `/api/models`, `/api/config` | B1, A4, A7 | test ทุก route | 25 |
| B3 | REST ใหม่: `/api/targets` (GET/POST/DELETE), `/api/profiles`, `POST /api/switch` (รับ `profileId`, `targetIds[]`, `dryRun`) | B1, A8 | test: switch หลาย target คืนผลรายตัว | 20 |
| B4 | Proxy แบบไม่ stream: `POST /proxy/:provider/v1/messages` แปลง request และ response รวม system prompt และ tool use | B1 | test เทียบ fixture | 35 |
| B5 | Proxy แบบ streaming: แปลง OpenAI SSE เป็น Anthropic SSE events (text และ tool call deltas) | B4 | test ลำดับ event ถูกต้อง | 40 |
| B6 | `GET /proxy/:provider/v1/models` และ `count_tokens` แบบประมาณ | B4 | Claude Code เริ่ม session ผ่าน proxy ได้ | 15 |

### Track C — CLI (`packages/cli`)

| ID | งาน | ต้องเสร็จก่อน | เกณฑ์ผ่าน | นาที |
| :--- | :--- | :--- | :--- | :--- |
| C1 | โครง CLI, parser, flags `--json`, `--project`, `--global` | A1 | `llmgw --help` | 15 |
| C2 | `connect`, `test`, `map`, `models add`, `status`, `reset` | C1, A4, A6, A7 | รันกับโฟลเดอร์ทดสอบได้ผลตรง | 30 |
| C3 | `targets add <path...>`, `targets list`, `targets remove` | C1, A5 | เพิ่มหลาย path ในคำสั่งเดียวได้ | 15 |
| C4 | `switch <profile> --targets all\|a,b,c [--dry-run] [--shared]` แสดงตารางผลรายโฟลเดอร์ | C3, A8 | exit code ไม่เป็น 0 เมื่อมีตัวพัง | 20 |
| C5 | `serve` เปิด server และ proxy | C1, B1 | `llmgw serve` แล้ว `/health` ตอบ | 10 |

### Track D — Desktop (`packages/desktop`)

| ID | งาน | ต้องเสร็จก่อน | เกณฑ์ผ่าน | นาที |
| :--- | :--- | :--- | :--- | :--- |
| D1 | Scaffold Electron + Next.js (static export) + Tailwind v4 + shadcn, เปิดหน้าต่างได้ในโหมด dev | A1 | `bun run dev` เปิดแอป | 35 |
| D2 | Main process: เปิด server ฝังในตัว, typed IPC, folder picker แบบเลือกหลายโฟลเดอร์, `safeStorage` สำหรับ API key | D1, B1 | เลือก 3 โฟลเดอร์แล้วได้ 3 path | 25 |
| D3 | หน้า Providers: Card grid + Configuration Drawer + ปุ่ม Test Connection ครบ 3 สถานะ | D1, B2 | ทดสอบ key ผิดขึ้นสีแดง 401 | 35 |
| D4 | หน้า Model Mapping: dropdown จาก `/api/models` + พิมพ์ Model ID เอง + Model Picker แบบ tag | D1, B2 | บันทึกแล้วไฟล์เปลี่ยนตรงตาม alias | 30 |
| D5 | **หน้า Targets:** เพิ่มหลายโฟลเดอร์, checkbox, gateway ปัจจุบันรายโฟลเดอร์, เลือก profile, `Apply to selected`, แสดงผลรายตัว | D2, B3 | สลับ 3 โฟลเดอร์ในคลิกเดียว | 40 |

### Track E — ตรวจรับและซ้อมเดโม

| ID | งาน | ต้องเสร็จก่อน | เกณฑ์ผ่าน | นาที |
| :--- | :--- | :--- | :--- | :--- |
| E1 | ทดสอบจริงกับ LLMGateway ด้วย key ของผู้ใช้ | C2 | Test Connection สำเร็จ, Claude Code ตอบผ่าน gateway | 15 |
| E2 | ทดสอบ proxy กับ Ollama หรือ LM Studio | B5, B6 | Claude Code คุยและเรียก tool ผ่าน proxy ได้ | 20 |
| E3 | ซ้อม flow เดโมบน Windows ตั้งแต่ต้นจนจบ + เขียน `README.md` และ demo script | ทั้งหมด | ซ้อมจบ 1 รอบไม่ติด | 30 |

---

## 4. ลำดับเวลา (เวลาไทย)

| ช่วง | งาน | จุดตรวจ |
| :--- | :--- | :--- |
| 17:00–18:30 | A1–A8, C1–C4 | **CLI สลับหลายโฟลเดอร์ได้** (เดโมได้แล้วแม้ส่วนอื่นไม่ทัน) |
| 18:30–20:15 | B1–B6, C5 | Claude Code ทำงานผ่าน proxy |
| 20:15–22:45 | D1–D5 | GUI ครบ 3 หน้า |
| 22:45–23:30 | E1–E3 | ซ้อมเดโม |
| 23:30–24:00 | เวลาสำรอง | – |

**ลำดับการตัดถ้าเวลาไม่พอ:** D4 → B6 (`count_tokens`) → D3 เหลือแค่ Test Connection → B5 (ใช้แบบไม่ stream) หน้า Targets (D5) และ CLI `switch` (C4) ไม่ตัด เพราะเป็นจุดขายของเดโม

## 5. นอกขอบเขตรอบนี้
ตัวติดตั้งและ code signing, auto-update, Presets (Budget / Max Performance), ทดสอบบน macOS, `llmgw init` แบบ interactive
