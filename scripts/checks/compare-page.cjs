/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * Comparison pages: the filtered record agrees with itself and says its scope in good grammar, the headline
 * numbers carry their definitions and links, and the jump links land below the header on phones and desktop.
 * Usage: node scripts/checks/compare-page.cjs [base URL]
 */
const { chromium } = require("playwright");
const base = process.argv[2] || process.env.SITE_URL || "https://football-bible.vercel.app";
const fails = [];
const ok = (cond, msg) => { console.log(`${cond ? "ok  " : "FAIL"} ${msg}`); if (!cond) fails.push(msg); };
const PANEL = "#head-to-head ~ div";
/** Opens a page and waits for it to settle; a slow background request must not fail the check. */
const open = async (page, url) => { await page.goto(url, { waitUntil: "load", timeout: 60000 }); await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {}); };

/** The record card as a reader sees it: the stated count, the three big numbers, and the rows listed under it. */
async function record(p) {
  return p.evaluate(() => {
    const head = document.querySelector("[data-h2h-count]");
    const card = head.closest(".card");
    const big = [...card.querySelectorAll(".display")].map((x) => Number(x.textContent));
    const table = card.nextElementSibling;
    return {
      n: Number(head.getAttribute("data-h2h-count")), text: head.innerText.replace(/\s+/g, " "), sum: big.reduce((a, b) => a + b, 0),
      rows: table ? table.querySelectorAll("tbody tr").length : 0, more: Boolean(document.querySelector("#head-to-head ~ div > button[aria-expanded]")),
    };
  });
}

(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });

  // El Clásico narrowed to the cup matches, then to nothing, then cleared, in both languages.
  for (const [lang, path, comp, one, zeroWord, clearWord] of [
    ["en", "/en/compare/clubs/real-madrid-vs-barcelona", "Copa del Rey", "recorded matches in Copa del Rey", "No recorded matches in", "Clear filters"],
    ["es", "/es/compare/clubs/real-madrid-vs-barcelona", "Copa del Rey", "partidos registrados en Copa del Rey", "No hay partidos registrados en", "Quitar filtros"],
  ]) {
    await open(p, base + path);
    const full = await record(p);
    ok(full.n === full.sum && full.n > 1, `${lang} El Clasico: full record ${full.n} = wins + draws (${full.sum})`);
    await p.click(`${PANEL} button:has-text("${comp}")`);
    const f = await record(p);
    ok(f.text.startsWith(`${f.n} ${one}`), `${lang} filter says "${f.n} ${one}" (got "${f.text.slice(0, 80)}")`);
    ok(f.text.includes(String(full.n)), `${lang} filtered view names the full record of ${full.n}`);
    ok(f.n >= 1 && f.n < full.n && f.n === f.sum && (f.more || f.rows === f.n), `${lang} filtered count, rows and results agree (${f.n}/${f.rows}/${f.sum})`);
    const decades = await p.$$eval("#head-to-head ~ div select option", (o) => o.map((x) => x.value).filter((v) => v !== "all"));
    // The Supercopa began in 1982, so the earliest decade on record has none of its matches.
    const superCup = "Supercopa de España";
    await p.click(`${PANEL} button:has-text("${superCup}")`);
    await p.selectOption(`${PANEL} select`, [...decades].sort((x, y) => parseInt(x, 10) - parseInt(y, 10))[0]);
    const zero = await p.textContent('[data-h2h-count="0"]');
    ok(zero.includes(zeroWord) && zero.includes(superCup), `${lang} empty combination names its scope ("${zero.trim().slice(0, 70)}")`);
    await p.click(`button:has-text("${clearWord}")`);
    const back = await record(p);
    ok(back.n === full.n && !back.text.includes(comp) && !back.text.includes(superCup), `${lang} clearing filters restores all ${full.n}`);
  }

  // Every competition filter on a national-team and a player comparison: count, results and rows agree.
  for (const [path, word] of [
    ["/en/compare/national-teams/brazil-vs-argentina", "recorded matches"],
    ["/es/compare/players/lionel-messi-vs-cristiano-ronaldo", "partidos registrados"],
    ["/en/compare/players/lionel-messi-vs-cristiano-ronaldo", "recorded matches"],
  ]) {
    await open(p, base + path);
    const full = await record(p);
    ok(full.text.includes(word) && full.n === full.sum, `${path}: "${full.text.slice(0, 50)}" and the record adds up`);
    const chips = await p.$$(`${PANEL} [role="group"] button`);
    for (const chip of chips.slice(1)) {
      await chip.click();
      const f = await record(p);
      const grammar = f.n === 1 ? /^1 (recorded match|match|partido) / : /^\d+ (recorded matches|matches|partidos) /;
      ok(f.n === f.sum && (f.more || f.rows === f.n) && grammar.test(f.text), `  ${(await chip.innerText()).replace(/\s+/g, " ")}: ${f.text.slice(0, 60)}`);
    }
  }

  // Evidence beside the headline numbers: each claim has links, and each link opens on the section it names.
  for (const [path, keys] of [
    ["/en/compare/players/lionel-messi-vs-cristiano-ronaldo", ["trophies", "goals", "meetings"]],
    ["/es/compare/players/lionel-messi-vs-cristiano-ronaldo", ["trophies", "goals", "meetings"]],
    ["/en/compare/clubs/real-madrid-vs-barcelona", ["trophies", "meetings"]],
    ["/es/compare/national-teams/brasil-vs-argentina", ["trophies", "meetings"]],
  ]) {
    await open(p, base + path);
    for (const k of keys) {
      const links = await p.$$eval(`[data-evidence="${k}"] a`, (a) => a.map((x) => x.href));
      ok(links.length > 0, `${path}: ${k} has ${links.length} evidence link(s)`);
      for (const href of links.filter((h) => !h.includes("/compare/"))) {
        const r = await p.request.get(href.split("#")[0]);
        const anchor = href.split("#")[1];
        ok(r.status() === 200 && (!anchor || (await r.text()).includes(`id="${anchor}"`)), `  ${href.replace(base, "")} opens${anchor ? " and has #" + anchor : ""}`);
      }
    }
  }

  // Jump links at two phone widths and on desktop, used from the keyboard.
  for (const [w, h] of [[360, 740], [390, 844], [1280, 900]]) {
    const q = await b.newPage({ viewport: { width: w, height: h } });
    for (const path of ["/en/compare/players/lionel-messi-vs-cristiano-ronaldo", "/es/compare/clubs/real-madrid-vs-barcelona"]) {
      await open(q, base + path);
      const overflow = await q.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      ok(overflow <= 0, `${w}px ${path}: no sideways page scroll (${overflow})`);
      const order = await q.evaluate(() => document.getElementById("short-answer").getBoundingClientRect().top < document.querySelector("[data-jump]").getBoundingClientRect().top);
      ok(order, `${w}px ${path}: short answer comes before the jump links`);
      const hrefs = await q.$$eval("[data-jump] a", (a) => a.map((x) => x.getAttribute("href")));
      for (const href of hrefs) {
        await q.evaluate(() => window.scrollTo(0, 0));
        await q.focus(`[data-jump] a[href="${href}"]`);
        await q.keyboard.press("Enter");
        await q.waitForTimeout(350);
        const pos = await q.evaluate((id) => {
          const el = document.getElementById(id);
          if (!el) return null;
          return { top: Math.round(el.getBoundingClientRect().top), header: Math.round(document.querySelector("header").getBoundingClientRect().bottom), vh: window.innerHeight, atEnd: window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2 };
        }, href.slice(1));
        ok(pos && pos.top >= pos.header - 1 && (pos.top < pos.vh * 0.6 || (pos.atEnd && pos.top < pos.vh)), `${w}px ${path} ${href}: heading at ${pos && pos.top}px, header ends at ${pos && pos.header}px`);
      }
    }
    await q.close();
  }

  await b.close();
  console.log(fails.length ? `\n${fails.length} failed` : "\nAll comparison page checks passed");
  process.exit(fails.length ? 1 : 0);
})();
