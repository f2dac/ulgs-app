// Builds the benchmark report (HTML + PDF) from runs/*/result.json, runs/*/eval.json and catalog.json.
// Run from e2e/: node bench/report.mjs
import { chromium } from "@playwright/test";
import { createRequire } from "node:module";
import { existsSync, readFileSync, readdirSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const HERE = path.dirname(new URL(import.meta.url).pathname).replace(/^\/([A-Z]:)/, "$1");
const RUNS = path.join(HERE, "runs");
const OUT = path.resolve(HERE, "..", "results");
const PDF = path.join(OUT, "llmgateway_3d_interactive_website_jobs_benchmarks.pdf");
const HTML = path.join(OUT, "llmgateway_3d_interactive_website_jobs_benchmarks.html");
mkdirSync(OUT, { recursive: true });

const require = createRequire(path.resolve(HERE, "..", "..", "packages", "desktop", "package.json"));
const sharp = require(require.resolve("sharp", { paths: [path.dirname(require.resolve("next/package.json"))] }));

const catalog = JSON.parse(readFileSync(path.join(HERE, "catalog.json"), "utf8"));
const order = JSON.parse(readFileSync(path.join(HERE, "models.json"), "utf8"));
const prompt = readFileSync(path.join(HERE, "prompt.md"), "utf8");

const CHECKS = [
  ["selfContained", "ไฟล์เดียว ไม่มี CDN", 1], ["glass", "Glassmorphism (backdrop-filter)", 1], ["animation", "Animation + transition", 0.5],
  ["noErrors", "ไม่มี JavaScript error", 0.75], ["layout", "Sidebar / navigation", 0.5], ["kpi", "KPI cards ≥ 3", 0.25],
  ["chart", "กราฟ (canvas/SVG)", 0.5], ["table", "ตารางเนื้อหา ≥ 3 แถว", 0.5], ["search", "ค้นหาแล้วกรองตาราง", 0.75],
  ["sort", "เรียงลำดับได้", 0.5], ["addItem", "ฟอร์มเพิ่มรายการ อัปเดตตารางทันที", 1], ["language", "ปุ่ม TH/EN เปลี่ยนภาษาจริง", 1],
  ["theme", "ปุ่มเปลี่ยนธีม", 1], ["mobile", "มือถือ 390px ไม่ล้นแนวนอน", 0.5], ["viewport", "meta viewport", 0.25],
];

const fmtInt = (n) => (n ?? 0).toLocaleString("en-US");
const fmtK = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(0)}k` : String(n ?? 0));
const fmtTime = (ms) => { const s = Math.round((ms ?? 0) / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

async function img(file, width) {
  if (!existsSync(file)) return "";
  const buf = await sharp(file).resize({ width, withoutEnlargement: true }).jpeg({ quality: 72 }).toBuffer();
  return `data:image/jpeg;base64,${buf.toString("base64")}`;
}

const rows = [];
for (const slug of readdirSync(RUNS)) {
  const rf = path.join(RUNS, slug, "result.json");
  if (!existsSync(rf)) continue;
  const r = JSON.parse(readFileSync(rf, "utf8"));
  const ef = path.join(RUNS, slug, "eval.json");
  const e = existsSync(ef) ? JSON.parse(readFileSync(ef, "utf8")) : { checks: {}, quality: 0, missing: true };
  const price = catalog[r.model]?.cheapest;
  // Re-read the stream: the job's own result line (not a later "task_summary"), or, for a run that was
  // stopped by the time limit, the usage of every API call (assistant messages, one per message id).
  const lines = readFileSync(path.join(RUNS, slug, "stream.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  const tok = (x) => (x?.input_tokens ?? 0) + (x?.output_tokens ?? 0) + (x?.cache_read_input_tokens ?? 0) + (x?.cache_creation_input_tokens ?? 0);
  // Some runs print a second, empty result line for a background task: keep the one with the usage.
  const main = lines.filter((m) => m.type === "result" && m.usage).sort((a, b) => tok(b.usage) - tok(a.usage))[0];
  let u = r.usage ?? {};
  if (main?.usage) {
    u = { input: main.usage.input_tokens ?? 0, output: main.usage.output_tokens ?? 0, cacheRead: main.usage.cache_read_input_tokens ?? 0, cacheWrite: main.usage.cache_creation_input_tokens ?? 0 };
    r.turns = main.num_turns ?? r.turns;
    r.usageSource = "result";
  }
  if (!(u.input + u.output + u.cacheRead + u.cacheWrite)) {
    const seen = new Map();
    for (const m of lines) if (m.type === "assistant" && m.message?.usage) seen.set(m.message.id, m.message.usage);
    u = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
    for (const x of seen.values()) {
      u.input += x.input_tokens ?? 0; u.output += x.output_tokens ?? 0;
      u.cacheRead += x.cache_read_input_tokens ?? 0; u.cacheWrite += x.cache_creation_input_tokens ?? 0;
    }
    r.turns = r.turns ?? seen.size;
    r.usageSource = "messages";
  }
  r.usage = u;
  r.totalTokens = u.input + u.output + u.cacheRead + u.cacheWrite;
  // A run stopped by the time limit never reports its usage.
  r.tokensKnown = r.totalTokens > 0;
  const cost = price && r.tokensKnown ? u.input * price.prompt + u.output * price.completion + u.cacheRead * price.cacheRead + u.cacheWrite * price.cacheWrite : null;
  const status = e.missing ? "ไม่มีไฟล์" : r.timedOut ? "หมดเวลา 25 นาที" : r.isError ? "จบด้วย error" : "สำเร็จ";
  const a1f = path.join(HERE, "attempt1", slug, "result.json");
  const attempt1 = existsSync(a1f) ? JSON.parse(readFileSync(a1f, "utf8")) : null;
  rows.push({ ...r, e, quality: e.missing ? 0 : e.quality, cost, price, status, attempt1, name: catalog[r.model]?.name ?? r.model });
}

// Value (คุ้มค่า): cost per quality point and minutes per quality point, each placed on a log scale between
// the best (10) and the worst (0) run, then averaged. A log scale keeps a 100x price gap from flattening the rest.
const scored = rows.filter((r) => r.quality > 0 && r.cost > 0);
const timed = rows.filter((r) => r.quality > 0);
const logScale = (x, lo, hi) => (hi === lo ? 10 : (10 * (Math.log(hi) - Math.log(x))) / (Math.log(hi) - Math.log(lo)));
const cpq = (r) => r.cost / r.quality;
const mpq = (r) => r.wallMs / 60000 / r.quality;
const [cLo, cHi] = [Math.min(...scored.map(cpq)), Math.max(...scored.map(cpq))];
const [tLo, tHi] = [Math.min(...timed.map(mpq)), Math.max(...timed.map(mpq))];
for (const r of rows) {
  if (r.quality > 0 && r.cost > 0) {
    r.costScore = logScale(cpq(r), cLo, cHi);
    r.timeScore = logScale(mpq(r), tLo, tHi);
    r.value = (r.costScore + r.timeScore) / 2;
  } else if (r.quality > 0) {
    // Usage unknown (stopped by the time limit): judged on time only.
    r.timeScore = logScale(mpq(r), tLo, tHi);
    r.value = r.timeScore;
  } else r.value = 0;
  r.total = Math.round((0.5 * r.quality + 0.5 * r.value) * 10) / 10;
}
rows.sort((a, b) => b.total - a.total || b.quality - a.quality || a.wallMs - b.wallMs);
rows.forEach((r, i) => (r.rank = i + 1));

const done = rows.filter((r) => r.status === "สำเร็จ").length;
const withFile = rows.filter((r) => !r.e.missing).length;
const perfect = rows.filter((r) => r.quality >= 10).length;
const totalCost = rows.reduce((s, r) => s + (r.cost ?? 0), 0);
const totalTok = rows.reduce((s, r) => s + (r.totalTokens ?? 0), 0);
const top = rows[0];
const fastest = [...rows].filter((r) => r.quality >= 9).sort((a, b) => a.wallMs - b.wallMs)[0];
const cheapest = [...rows].filter((r) => r.quality >= 9 && r.cost).sort((a, b) => a.cost - b.cost)[0];

const toolText = (t) => Object.entries(t ?? {}).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(", ") || "-";
const bar = (v, max = 10, cls = "") => `<div class="bar ${cls}"><span style="width:${Math.max(0, Math.min(100, (v / max) * 100))}%"></span></div>`;

const table = rows.map((r) => `<tr class="${r.quality === 0 ? "dim" : ""}">
  <td class="rank">${r.rank}</td>
  <td><b>${esc(r.name)}</b><div class="mono small">${esc(r.model)}</div><div class="mono small muted">${esc(r.requested)}</div></td>
  <td class="num total">${r.total.toFixed(1)}${bar(r.total, 10, "t")}</td>
  <td class="num">${r.quality.toFixed(2)}</td>
  <td class="num">${r.value.toFixed(2)}</td>
  <td class="num">${fmtTime(r.wallMs)}</td>
  <td class="num">${r.turns ?? "-"}</td>
  <td class="small">${r.toolUses} <span class="muted">(${esc(toolText(r.tools))})</span></td>
  <td class="num small">${r.tokensKnown ? `${fmtK(r.totalTokens)}<div class="muted">out ${fmtK(r.usage?.output)}</div>` : '<span class="muted">ไม่ทราบ</span>'}</td>
  <td class="num">${r.cost != null ? "$" + r.cost.toFixed(3) : "-"}</td>
  <td class="small">${esc(r.status)}${r.thinkingOff ? '<div class="muted">thinking off</div>' : ""}${r.maxOutput64k ? '<div class="muted">รอบ 2: output 64k</div>' : ""}</td>
</tr>`).join("");

const cards = [];
for (const r of rows) {
  const dir = path.join(RUNS, r.slug, "shots");
  const [desk, mob, theme, lang] = await Promise.all([img(path.join(dir, "desktop.png"), 760), img(path.join(dir, "mobile.png"), 240), img(path.join(dir, "theme.png"), 380), img(path.join(dir, "language.png"), 380)]);
  const checks = CHECKS.map(([k, label]) => `<li class="${r.e.checks?.[k] ? "ok" : "no"}">${r.e.checks?.[k] ? "✓" : "✗"} ${esc(label)}${r.e.notes?.[k] && !r.e.checks?.[k] ? ` <span class="muted">(${esc(r.e.notes[k])})</span>` : ""}</li>`).join("");
  cards.push(`<section class="card">
  <header><div><span class="pill">#${r.rank}</span> <b>${esc(r.name)}</b> <span class="mono muted">${esc(r.model)}</span></div>
  <div class="score">${r.total.toFixed(1)}<small>/10</small></div></header>
  <div class="meta">ประสิทธิภาพ ${r.quality.toFixed(2)} · คุ้มค่า ${r.value.toFixed(2)} · เวลา ${fmtTime(r.wallMs)} · ${r.turns ?? "-"} turns · tools ${r.toolUses} · tokens ${r.tokensKnown ? fmtInt(r.totalTokens) : "ไม่ทราบ (หมดเวลา)"} · ประมาณ ${r.cost != null ? "$" + r.cost.toFixed(3) : "-"} · ${esc(r.status)} · ไฟล์ ${fmtK(r.e.htmlBytes ?? 0)}B</div>
  ${r.e.missing ? `<p class="muted">ไม่มี index.html ให้ตรวจ${r.errorText ? `: ${esc(r.errorText)}` : ""}</p>` : `
  <div class="shots"><img class="desk" src="${desk}"><img class="mob" src="${mob}"></div>
  <div class="shots2">${lang ? `<figure><img src="${lang}"><figcaption>หลังกดปุ่มภาษา</figcaption></figure>` : ""}${theme ? `<figure><img src="${theme}"><figcaption>หลังกดปุ่มธีม</figcaption></figure>` : ""}</div>
  <ul class="checks">${checks}</ul>`}
  ${r.errorText && !r.e.missing ? `<p class="small muted">Claude Code จบด้วย: ${esc(r.errorText)}</p>` : ""}
</section>`);
}

const date = new Date().toLocaleDateString("th-TH", { year: "numeric", month: "long", day: "numeric" });
const html = `<!doctype html><html lang="th"><head><meta charset="utf-8"><title>LLMGateway 3D interactive website jobs benchmark</title>
<style>
@page { size: A4 landscape; margin: 12mm; }
* { box-sizing: border-box; }
body { font-family: "Segoe UI", "Leelawadee UI", Tahoma, sans-serif; color: #1f2430; font-size: 10.5px; margin: 0; }
h1 { font-size: 26px; margin: 0 0 4px; } h2 { font-size: 16px; margin: 18px 0 8px; border-bottom: 2px solid #f2c14e; padding-bottom: 4px; }
.cover { padding: 26px 30px; border-radius: 14px; background: linear-gradient(135deg, #1e2a4a, #3b2f6b 55%, #b9382f); color: #fff; }
.cover .sub { opacity: .85; font-size: 13px; } .kpis { display: grid; grid-template-columns: repeat(6, 1fr); gap: 10px; margin-top: 18px; }
.kpis div { background: rgba(255,255,255,.12); border: 1px solid rgba(255,255,255,.25); border-radius: 10px; padding: 10px; }
.kpis b { display: block; font-size: 20px; } .kpis span { font-size: 10px; opacity: .85; }
.grid2 { display: grid; grid-template-columns: 1.3fr 1fr; gap: 16px; }
.box { border: 1px solid #e3e6ee; border-radius: 10px; padding: 10px 12px; background: #fafbfd; }
table { width: 100%; border-collapse: collapse; } th, td { padding: 4px 5px; border-bottom: 1px solid #e8eaf0; vertical-align: top; text-align: left; }
th { background: #f1f3f8; font-size: 9.5px; text-transform: uppercase; letter-spacing: .03em; color: #555; }
tr { break-inside: avoid; } tr.dim td { color: #999; }
.num { text-align: right; white-space: nowrap; } .rank { font-weight: 700; text-align: center; } .total { font-weight: 700; font-size: 12px; }
.mono { font-family: Consolas, monospace; } .small { font-size: 9px; } .muted { color: #8a90a0; }
.bar { height: 4px; background: #eceff5; border-radius: 3px; margin-top: 2px; } .bar span { display: block; height: 100%; border-radius: 3px; background: #6c5ce7; }
.bar.t span { background: linear-gradient(90deg, #f2c14e, #e0392b); }
.card { break-inside: avoid; page-break-inside: avoid; border: 1px solid #e3e6ee; border-radius: 12px; padding: 10px 12px; margin: 0 0 12px; }
.card header { display: flex; justify-content: space-between; align-items: center; } .card .score { font-size: 22px; font-weight: 800; color: #b9382f; } .card .score small { font-size: 11px; color: #999; }
.pill { background: #1e2a4a; color: #fff; border-radius: 99px; padding: 1px 8px; font-size: 10px; }
.meta { color: #555; margin: 4px 0 8px; }
.shots { display: flex; gap: 10px; align-items: flex-start; } .shots .desk { width: 74%; border-radius: 6px; border: 1px solid #ddd; } .shots .mob { width: 22%; border-radius: 6px; border: 1px solid #ddd; }
.shots2 { display: flex; gap: 10px; margin-top: 6px; } .shots2 figure { margin: 0; width: 37%; } .shots2 img { width: 100%; border-radius: 6px; border: 1px solid #ddd; } figcaption { font-size: 9px; color: #888; }
.checks { columns: 3; list-style: none; padding: 0; margin: 8px 0 0; font-size: 9.5px; } .checks li.ok { color: #1a7f45; } .checks li.no { color: #c0392b; }
pre { white-space: pre-wrap; font-size: 9.5px; background: #f6f7fb; padding: 8px; border-radius: 8px; margin: 0; }
ul.find li { margin-bottom: 4px; }
.pb { page-break-before: always; }
</style></head><body>
<div class="cover">
  <div class="sub">LLM Gateway Switcher · Claude Code + LLMGateway</div>
  <h1>LLMGateway 3D Interactive Website Jobs Benchmark</h1>
  <div class="sub">งาน: สร้าง Backend CMS แบบ interactive (glassmorphism, TH/EN, เปลี่ยนธีม, responsive) ในไฟล์ HTML เดียว · ${esc(date)}</div>
  <div class="kpis">
    <div><b>${rows.length}</b><span>models ที่ทดสอบ</span></div>
    <div><b>${withFile}</b><span>ส่งไฟล์ index.html</span></div>
    <div><b>${done}</b><span>Claude Code จบงานปกติ</span></div>
    <div><b>${perfect}</b><span>ผ่านครบ 15 ข้อ (10.0)</span></div>
    <div><b>${fmtK(totalTok)}</b><span>tokens ทั้งหมด</span></div>
    <div><b>$${totalCost.toFixed(2)}</b><span>ค่าใช้จ่ายประมาณ (ราคาตลาด)</span></div>
  </div>
</div>

<div class="grid2">
<div>
<h2>สรุปผล</h2>
<ul class="find">
  <li>อันดับ 1: <b>${esc(top.name)}</b> (${esc(top.model)}) คะแนนรวม <b>${top.total.toFixed(1)}</b> · ประสิทธิภาพ ${top.quality.toFixed(2)} · คุ้มค่า ${top.value.toFixed(2)} · ${fmtTime(top.wallMs)} นาที · ประมาณ $${top.cost?.toFixed(3)}</li>
  ${fastest ? `<li>เร็วที่สุดในกลุ่มที่ได้ประสิทธิภาพ ≥ 9: <b>${esc(fastest.name)}</b> ${fmtTime(fastest.wallMs)} นาที</li>` : ""}
  ${cheapest ? `<li>ถูกที่สุดในกลุ่มที่ได้ประสิทธิภาพ ≥ 9: <b>${esc(cheapest.name)}</b> ประมาณ $${cheapest.cost.toFixed(3)}</li>` : ""}
  <li>ชื่อ model แบบมี provider prefix ในไฟล์ settings.local.json (เช่น <span class="mono">alibaba/kimi-k3.1-pro:ap-tokyo</span>) ถูก LLMGateway ปฏิเสธ 29 จาก 30 ตัว: "Direct provider routing is not available on coding plans" จึงทดสอบด้วยชื่อ canonical (ตัด prefix และ region ออก) ซึ่งเรียกได้ครบทั้ง 30 ตัว</li>
  ${rows.filter((r) => r.attempt1).length ? `<li>${rows.filter((r) => r.attempt1).map((r) => `<span class="mono">${esc(r.model)}</span>`).join(", ")} รอบแรกเขียนไฟล์ทั้งไฟล์ในคำตอบเดียวจนชนเพดาน output 32,000 tokens ของ Claude Code (ไม่ได้ไฟล์) จึงรันรอบ 2 ด้วย CLAUDE_CODE_MAX_OUTPUT_TOKENS=64000 ตารางใช้ผลรอบ 2 และนับเวลา/tokens ของรอบ 2 เท่านั้น</li>` : ""}
  <li><span class="mono">nemotron-3-ultra-550b</span> และ <span class="mono">qwen3-coder-flash</span> ไม่รองรับ reasoning: Claude Code ค่าเริ่มต้นได้ error 400 ทันที ต้องปิด thinking (MAX_THINKING_TOKENS=0) จึงทำงานได้</li>
  ${rows.filter((r) => r.timedOut).length ? `<li>หมดเวลา 25 นาที: ${rows.filter((r) => r.timedOut).map((r) => `<span class="mono">${esc(r.model)}</span>`).join(", ")} (ตรวจไฟล์ที่เขียนไว้ก่อนหมดเวลา)</li>` : ""}
  ${rows.filter((r) => r.isError && !r.timedOut && !r.e.missing).length ? `<li>จบด้วย error หลังเขียนไฟล์แล้ว: ${rows.filter((r) => r.isError && !r.timedOut && !r.e.missing).map((r) => `<span class="mono">${esc(r.model)}</span>`).join(", ")}</li>` : ""}
</ul>
</div>
<div>
<h2>วิธีให้คะแนน (เต็ม 10.0)</h2>
<div class="box">
<b>คะแนนรวม = 50% ประสิทธิภาพ + 50% คุ้มค่า</b><br>
<b>ประสิทธิภาพ (0–10)</b>: ตรวจอัตโนมัติ 15 ข้อด้วย Microsoft Edge (Playwright) โดยกดใช้งานจริง: ${CHECKS.map(([, l, w]) => `${esc(l)} ${w}`).join(" · ")}<br>
<b>คุ้มค่า (0–10)</b>: ค่าเฉลี่ยของ (1) ค่าใช้จ่ายต่อ 1 คะแนนประสิทธิภาพ และ (2) เวลาต่อ 1 คะแนน แต่ละตัววัดบนสเกล log: ดีที่สุด = 10 แย่ที่สุด = 0 ค่าใช้จ่ายคำนวณจาก tokens จริง × ราคาตลาดของ provider ที่ถูกที่สุดใน /v1/models ของ LLMGateway (coding plan อาจคิดเงินต่างจากนี้) · งานที่หมดเวลาไม่มีรายงาน tokens จึงใช้คะแนนเวลาอย่างเดียว<br>
<span class="muted">ทุก model ใช้ prompt เดียวกัน, Claude Code ${esc("2.1.326")} โหมด -p, เครื่องมือ Write/Edit/Read/Glob/Grep/WebSearch/WebFetch (ปิด Bash), รันพร้อมกัน 6 งาน, จำกัด 25 นาทีต่องาน, ไม่มีการแก้โค้ดด้วยมือ</span>
</div>
</div>
</div>

<h2>อันดับรวม</h2>
<table><thead><tr><th>#</th><th>Model (canonical / ที่ขอในไฟล์)</th><th class="num">รวม</th><th class="num">ประสิทธิภาพ</th><th class="num">คุ้มค่า</th><th class="num">เวลา</th><th class="num">Turns</th><th>Tool uses</th><th class="num">Tokens</th><th class="num">ค่าใช้จ่าย*</th><th>สถานะ</th></tr></thead>
<tbody>${table}</tbody></table>
<p class="small muted">* ประมาณจากราคาตลาดต่อ token ของ provider ที่ถูกที่สุด รวม cache read/write · Tool uses นับทุกครั้งที่ model เรียกเครื่องมือ รวมครั้งที่ถูกปฏิเสธ (เช่น Bash ที่ปิดไว้) · Tokens = input + output + cache read + cache write ตามที่ Claude Code รายงาน · เวลา = wall-clock ของงานทั้งงาน</p>

<h2 class="pb">Prompt ที่ใช้</h2>
<pre>${esc(prompt)}</pre>

<h2>ผลงานแต่ละ model (ภาพจากไฟล์ HTML จริง)</h2>
${cards.join("\n")}
</body></html>`;

writeFileSync(HTML, html);
const browser = await chromium.launch({ channel: "msedge" });
const page = await browser.newPage();
await page.goto(pathToFileURL(HTML).href, { waitUntil: "load" });
await page.pdf({ path: PDF, format: "A4", landscape: true, printBackground: true, margin: { top: "10mm", bottom: "12mm", left: "10mm", right: "10mm" },
  displayHeaderFooter: true, headerTemplate: "<span></span>",
  footerTemplate: '<div style="font-size:8px;color:#888;width:100%;text-align:center">LLMGateway benchmark · <span class="pageNumber"></span>/<span class="totalPages"></span></div>' });
await browser.close();
console.log(PDF);
for (const r of rows) console.log(String(r.rank).padStart(2), r.total.toFixed(1), r.quality.toFixed(2), r.value.toFixed(2), r.model, r.status);
