// Opens each model's index.html in Edge, checks the brief's requirements, takes screenshots and writes
// runs/<slug>/eval.json. Run from e2e/: node bench/eval.mjs [model-substring...]
import { chromium } from "@playwright/test";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const HERE = path.dirname(new URL(import.meta.url).pathname).replace(/^\/([A-Z]:)/, "$1");
const RUNS = path.join(HERE, "runs");
const filters = process.argv.slice(2);
const THAI = /[฀-๿]/g;

// Weights add up to 10. Each check is pass/fail and recorded with a short note.
const WEIGHTS = {
  selfContained: 1, glass: 1, animation: 0.5, noErrors: 0.75, layout: 0.5, kpi: 0.25, chart: 0.5,
  table: 0.5, search: 0.75, sort: 0.5, addItem: 1, language: 1, theme: 1, mobile: 0.5, viewport: 0.25,
};

const visibleText = (page) => page.evaluate(() => document.body?.innerText ?? "");
const thaiRatio = (t) => (t.match(THAI)?.length ?? 0) / Math.max(1, t.replace(/\s/g, "").length);
// The biggest table on screen, and its visible data rows ("no results" placeholder rows excluded).
const MAIN_TABLE = `(() => [...document.querySelectorAll("table")]
  .filter((t) => { const r = t.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(t).visibility !== "hidden"; })
  .map((t) => ({ t, cols: Math.max(0, ...[...t.rows].slice(0, 2).map((r) => r.cells.length)) }))
  // Content tables have several columns; a two-column table is usually chart data.
  .sort((a, b) => (b.cols >= 3) - (a.cols >= 3) || b.t.rows.length - a.t.rows.length)[0]?.t)()`;
const rowCount = (page) =>
  page.evaluate((T) => {
    const t = eval(T);
    if (!t) return 0;
    const rows = t.tBodies.length ? [...t.tBodies].flatMap((b) => [...b.rows]) : [...t.rows].slice(1);
    return rows.filter((r) => r.offsetParent !== null && r.cells.length > 1 && !/no (results|matching|items|posts|data)|not found|ไม่พบ|ไม่มีข้อมูล/i.test(r.textContent ?? "")).length;
  }, MAIN_TABLE);

const tableVisible = async (page) => (await rowCount(page)) >= 2;

// Many dashboards keep the content table on its own view. Open it through the navigation, content links first.
async function showTable(page) {
  if (await tableVisible(page)) return true;
  const nav = page.locator("nav a, nav button, aside a, aside button, [data-view], [data-page], [data-section], [data-tab], [role=tab]");
  const n = Math.min(await nav.count(), 20);
  const order = [];
  for (let i = 0; i < n; i++) {
    const text = ((await nav.nth(i).textContent().catch(() => "")) ?? "") + " " + ((await nav.nth(i).getAttribute("data-view").catch(() => "")) ?? "");
    order.push({ i, score: /product|post|content|article|item|page|table|สินค้า|บทความ|เนื้อหา|โพสต์|รายการ/i.test(text) ? 0 : 1 });
  }
  order.sort((a, b) => a.score - b.score);
  for (const { i } of order) {
    const el = nav.nth(i);
    if (!(await el.isVisible().catch(() => false))) continue;
    await el.click({ timeout: 1500 }).catch(() => {});
    await page.waitForTimeout(600);
    if (await tableVisible(page)) return true;
  }
  return false;
}

async function clickFirst(page, candidates) {
  for (const loc of candidates) {
    const n = await loc.count().catch(() => 0);
    for (let i = 0; i < Math.min(n, 4); i++) {
      const el = loc.nth(i);
      if (await el.isVisible().catch(() => false)) {
        await el.click({ timeout: 2000 }).catch(() => {});
        await page.waitForTimeout(700);
        return true;
      }
    }
  }
  return false;
}

async function evaluate(slug) {
  const result = JSON.parse(readFileSync(path.join(RUNS, slug, "result.json"), "utf8"));
  const file = path.join(result.dir, "index.html");
  const out = { slug, model: result.model, checks: {}, notes: {}, shots: {}, quality: 0, htmlBytes: 0 };
  const pass = (k, ok, note = "") => { out.checks[k] = Boolean(ok); if (note) out.notes[k] = note; };
  if (!existsSync(file)) {
    out.missing = true;
    writeFileSync(path.join(RUNS, slug, "eval.json"), JSON.stringify(out, null, 2));
    return out;
  }
  const html = readFileSync(file, "utf8");
  out.htmlBytes = statSync(file).size;
  const extra = readdirSync(result.dir).filter((f) => f !== "index.html");
  out.extraFiles = extra;

  const external = html.match(/<(script|link|img|iframe)[^>]+(src|href)\s*=\s*["']?(https?:)?\/\/[^"'\s>]+/gi) ?? [];
  const cssExternal = html.match(/(@import|url\()\s*["']?(https?:)?\/\/[^"')]+/gi) ?? [];
  pass("selfContained", !external.length && !cssExternal.length, [...external, ...cssExternal].slice(0, 2).join(" | "));
  pass("glass", /backdrop-filter\s*:\s*[^;]*blur/i.test(html));
  pass("animation", /@keyframes/i.test(html) && /transition\s*:/i.test(html));
  pass("viewport", /<meta[^>]+name=["']viewport["']/i.test(html));

  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e.message).slice(0, 160)));
    // Block anything off the machine, so a file that still links a CDN is judged as it would run offline.
    await page.route(/^https?:/, (r) => r.abort());
    await page.goto(pathToFileURL(file).href, { waitUntil: "load", timeout: 30_000 }).catch((e) => errors.push(`load: ${e.message}`));
    await page.waitForTimeout(2500);
    const shotDir = path.join(RUNS, slug, "shots");
    mkdirSync(shotDir, { recursive: true });
    await page.screenshot({ path: path.join(shotDir, "desktop.png") });
    out.shots.desktop = "desktop.png";

    pass("layout", await page.locator("nav, aside, [class*=sidebar i], [id*=sidebar i]").count() > 0);
    const kpis = await page.evaluate(() =>
      [...document.querySelectorAll("[class*=kpi i], [class*=stat i], [class*=metric i], [class*=card i]")].filter((e) => /\d/.test(e.textContent ?? "")).length);
    pass("kpi", kpis >= 3, `${kpis} cards with numbers`);
    const chart = await page.evaluate(() =>
      [...document.querySelectorAll("canvas, svg")].some((e) => { const r = e.getBoundingClientRect(); return r.width >= 120 && r.height >= 60; }));
    pass("chart", chart);
    const shown = await showTable(page);
    const rows0 = shown ? await rowCount(page) : 0;
    pass("table", rows0 >= 3, shown ? `${rows0} rows` : "no visible table");
    if (shown) { await page.screenshot({ path: path.join(shotDir, "table.png") }); out.shots.table = "table.png"; }

    // Search: type into a search box and expect fewer rows.
    // Search: type into each visible search box until one filters the table.
    const boxes = page.locator('input[type=search], input[placeholder*="search" i], input[placeholder*="ค้นหา"], input[id*=search i], input[class*=search i], input[aria-label*=search i]');
    let searchNote = "no visible search box";
    let filtered = false;
    for (let i = 0; i < Math.min(await boxes.count(), 4) && rows0 >= 2 && !filtered; i++) {
      const box = boxes.nth(i);
      if (!(await box.isVisible().catch(() => false))) continue;
      await box.fill("zzzz-no-match");
      await box.press("Enter").catch(() => {});
      await page.waitForTimeout(700);
      const rows1 = await rowCount(page);
      searchNote = `${rows0} → ${rows1} rows`;
      filtered = rows1 < rows0;
      await box.fill("");
      await box.press("Enter").catch(() => {});
      await page.waitForTimeout(400);
      if (!(await tableVisible(page))) await showTable(page);
    }
    pass("search", filtered, searchNote);

    // Sort: click a header and expect the first row to change.
    const firstRow = () => page.evaluate((T) => {
      const t = eval(T);
      const rows = t ? (t.tBodies.length ? [...t.tBodies].flatMap((b) => [...b.rows]) : [...t.rows].slice(1)) : [];
      return rows.find((r) => r.offsetParent !== null)?.textContent?.trim() ?? "";
    }, MAIN_TABLE);
    let sorted = false;
    // Click the sort control itself when the header holds one (a button inside the th), else the th.
    const ths = (await page.locator("table th button:visible, table th [data-sort]:visible").count()) ? page.locator("table th button:visible, table th [data-sort]:visible") : page.locator("table th:visible");
    const thCount = Math.min(await ths.count(), 6);
    for (let i = 0; i < thCount && !sorted; i++) {
      const before = await firstRow();
      await ths.nth(i).click({ timeout: 1500 }).catch(() => {});
      await page.waitForTimeout(400);
      let after = await firstRow();
      if (after === before) { await ths.nth(i).click({ timeout: 1500 }).catch(() => {}); await page.waitForTimeout(400); after = await firstRow(); }
      sorted = after !== before && after !== "";
    }
    // Or a "Sort by" dropdown.
    const sortSelects = page.locator('select[id*=sort i], select[name*=sort i], select[aria-label*=sort i], select[class*=sort i]');
    for (let i = 0; i < Math.min(await sortSelects.count(), 2) && !sorted; i++) {
      const sel = sortSelects.nth(i);
      if (!(await sel.isVisible().catch(() => false))) continue;
      const n = await sel.locator("option").count();
      const before = await firstRow();
      for (let k = 0; k < n && !sorted; k++) {
        await sel.selectOption({ index: k }).catch(() => {});
        await page.waitForTimeout(400);
        const after = await firstRow();
        sorted = after !== before && after !== "";
      }
    }
    pass("sort", sorted);

    // Add item: try each add/new button (up to 4): open the form, fill the visible fields, save,
    // and expect one more row (or the new item found through search on a paged table).
    const before = await rowCount(page);
    let added = false;
    const openers = page.getByRole("button", { name: /add|new|create|เพิ่ม|สร้าง|^\+/i });
    const openerCount = Math.min(await openers.count(), 4);
    if (!openerCount) out.notes.addItem = "no add button";
    for (let o = 0; o < openerCount && !added; o++) {
      const opener = openers.nth(o);
      if (!(await opener.isVisible().catch(() => false))) continue;
      if (!(await tableVisible(page))) await showTable(page);
      await opener.click({ timeout: 2000 }).catch(() => {});
      await page.waitForTimeout(700);
      // The form is the visible dialog, modal or form that has editable fields.
      let scope = null;
      const cands = page.locator("dialog[open], [role=dialog], [class*=modal i], [class*=drawer i], form");
      for (let i = 0; i < Math.min(await cands.count(), 20); i++) {
        const c = cands.nth(i);
        if (!(await c.isVisible().catch(() => false))) continue;
        if ((await c.locator("input:visible:not([type=search]), textarea:visible").count()) > 0) { scope = c; break; }
      }
      if (!scope) { await page.keyboard.press("Escape").catch(() => {}); continue; }
      const inputs = scope.locator("input:visible:not([type=search]), textarea:visible");
      const n = Math.min(await inputs.count(), 8);
      for (let i = 0; i < n; i++) {
        const el = inputs.nth(i);
        const type = (await el.getAttribute("type").catch(() => "")) ?? "";
        if (/checkbox|radio|file|hidden|search/i.test(type)) continue;
        const hint = [await el.getAttribute("inputmode").catch(() => ""), await el.getAttribute("id").catch(() => ""), await el.getAttribute("name").catch(() => ""), await el.getAttribute("placeholder").catch(() => "")].join(" ");
        const numeric = /numeric|decimal|price|stock|qty|quantity|amount|count|views|cost|ราคา|จำนวน/i.test(hint);
        const v = /number|range/.test(type) || numeric ? "42" : /date/.test(type) ? "2026-11-26" : /email/.test(type) ? "bench@example.com" : /url/.test(type) ? "https://example.com" : "Bench Item 42";
        await el.fill(v).catch(() => {});
      }
      const selects = scope.locator("select:visible");
      for (let i = 0; i < Math.min(await selects.count(), 4); i++) await selects.nth(i).selectOption({ index: 1 }).catch(() => {});
      await clickFirst(page, [scope.locator("button[type=submit]"), scope.getByRole("button", { name: /save|submit|add|create|confirm|publish|บันทึก|เพิ่ม|ยืนยัน|ตกลง|เผยแพร่/i })]);
      await page.waitForTimeout(800);
      if (!(await tableVisible(page))) await showTable(page);
      const after = await rowCount(page);
      added = after > before || (before > 0 && (await visibleText(page)).includes("Bench Item 42"));
      out.notes.addItem = `${before} → ${after} rows`;
      await page.keyboard.press("Escape").catch(() => {});
      // A paged table may keep the same row count: look the new item up through the search box.
      if (!added && before > 0) {
        for (let i = 0; i < Math.min(await boxes.count(), 4) && !added; i++) {
          const box = boxes.nth(i);
          if (!(await box.isVisible().catch(() => false))) continue;
          await box.fill("Bench Item 42");
          await page.waitForTimeout(700);
          added = (await rowCount(page)) >= 1 && (await visibleText(page)).includes("Bench Item 42");
          await box.fill("");
          await page.waitForTimeout(300);
        }
        if (added) out.notes.addItem += " (found on search)";
      }
    }
    pass("addItem", added, out.notes.addItem);

    // Language toggle: click language controls one by one (the inactive language first) until the Thai
    // share of the visible text changes clearly. A segmented EN | TH control needs the inactive side.
    const t0 = thaiRatio(await visibleText(page));
    const wantThai = t0 < 0.15;
    const langCands = [
      page.getByRole("button", { name: wantThai ? /^(TH|ไทย|Thai|ภาษาไทย)$/i : /^(EN|English|อังกฤษ)$/i }),
      page.getByRole("button", { name: /^(TH|EN|TH\s*\/\s*EN|EN\s*\/\s*TH|ไทย|English|ภาษา|Language|🌐.*)$/i }),
      page.locator("[id*=lang i], [class*=lang i], [data-lang], [data-langset], [aria-label*=lang i], [title*=lang i], [aria-label*=ภาษา]").filter({ hasNot: page.locator("option") }),
      page.getByText(wantThai ? /^(TH|ไทย)$/ : /^(EN|English)$/),
    ];
    let t1 = t0;
    let langClicked = false;
    outer: for (const loc of langCands) {
      for (let i = 0; i < Math.min(await loc.count().catch(() => 0), 6); i++) {
        const el = loc.nth(i);
        if (!(await el.isVisible().catch(() => false))) continue;
        await el.click({ timeout: 1500 }).catch(() => {});
        await page.waitForTimeout(600);
        langClicked = true;
        t1 = thaiRatio(await visibleText(page));
        if (Math.abs(t1 - t0) > 0.15) break outer;
      }
    }
    pass("language", langClicked && Math.abs(t1 - t0) > 0.15, `Thai share ${(t0 * 100).toFixed(0)}% → ${(t1 * 100).toFixed(0)}%`);
    await page.screenshot({ path: path.join(shotDir, "language.png") });
    out.shots.language = "language.png";

    // Theme toggle: the page background or the theme attribute must change.
    const themeState = () => page.evaluate(() => {
      const de = document.documentElement, b = document.body;
      return [getComputedStyle(b).backgroundColor, getComputedStyle(b).backgroundImage.slice(0, 80), getComputedStyle(b).color, de.className, b.className, de.dataset.theme ?? "", b.dataset.theme ?? "", getComputedStyle(de).getPropertyValue("--bg")].join("|");
    });
    const s0 = await themeState();
    const themeClicked = await clickFirst(page, [
      page.locator("[id*=theme i], [class*=theme i], [aria-label*=theme i], [title*=theme i], [data-theme-toggle], [aria-label*=dark i], [aria-label*=ธีม]").filter({ hasNot: page.locator("option") }),
      page.getByRole("button", { name: /theme|dark|light|ธีม|โหมด|🌙|☀|☾|◐/i }),
    ]);
    const s1 = await themeState();
    pass("theme", themeClicked && s1 !== s0);
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(shotDir, "theme.png") });
    out.shots.theme = "theme.png";

    pass("noErrors", errors.length === 0, errors.slice(0, 2).join(" | "));
    out.errors = errors;

    // Phone width: nothing may overflow sideways.
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
    const mp = await phone.newPage();
    await mp.route(/^https?:/, (r) => r.abort());
    await mp.goto(pathToFileURL(file).href, { waitUntil: "load", timeout: 30_000 }).catch(() => {});
    await mp.waitForTimeout(2000);
    const overflow = await mp.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    pass("mobile", overflow <= 4, `overflow ${overflow}px`);
    await mp.screenshot({ path: path.join(shotDir, "mobile.png") });
    out.shots.mobile = "mobile.png";
  } finally {
    await browser.close();
  }
  out.quality = Number(Object.entries(WEIGHTS).reduce((s, [k, w]) => s + (out.checks[k] ? w : 0), 0).toFixed(2));
  writeFileSync(path.join(RUNS, slug, "eval.json"), JSON.stringify(out, null, 2));
  return out;
}

const slugs = readdirSync(RUNS).filter((s) => existsSync(path.join(RUNS, s, "result.json"))).filter((s) => !filters.length || filters.some((f) => s.includes(f)));
for (const slug of slugs) {
  try {
    const r = await evaluate(slug);
    const failed = Object.entries(r.checks).filter(([, v]) => !v).map(([k]) => k);
    console.log(`${String(r.quality).padStart(5)}  ${slug}${r.missing ? "  (no index.html)" : ""}  ${failed.length ? "missing: " + failed.join(", ") : ""}`);
  } catch (e) {
    console.log(`ERROR ${slug}: ${e.message}`);
  }
}
