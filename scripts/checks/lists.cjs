/**
 * Top-ten check: a reader can go from the rankings to a personal list, share it, and someone else can open it.
 * Failure cases covered:
 *  - no way from the player rankings (or a comparison) to the builder;
 *  - the builder not offering its two starts, or a reorder not reaching the shared address;
 *  - a shared list opening differently in a fresh session, after a reload, or in Spanish;
 *  - Copy link giving no feedback or copying the wrong address;
 *  - a name that cannot be found breaking the page or disturbing the order of the rest, or an old address
 *    (a renamed club) not being followed;
 *  - a reader's list offered to search engines, or shared without a preview image.
 * Usage: node scripts/checks/lists.cjs [https://football-bible.vercel.app]
 */
const { chromium } = require("playwright");
const base = process.argv[2] ?? "https://football-bible.vercel.app";

(async () => {
  const browser = await chromium.launch();
  let failed = 0;
  const check = (name, ok, detail = "") => { if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || !detail ? "" : ": " + detail}`); };
  const names = (page) => page.locator("ol.card li a").allTextContents();

  // 1. From the rankings to the builder, with our ten already in it.
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, permissions: ["clipboard-read", "clipboard-write"] });
  const page = await context.newPage();
  await page.goto(`${base}/en/rankings/players`, { waitUntil: "load" });
  const entry = page.getByRole("link", { name: /Make your own top 10 from this ranking/ });
  check("rankings: entry point to the builder", (await entry.count()) === 1);
  const ranked = (await page.locator("tbody tr").evaluateAll((rows) => rows.slice(0, 10).map((r) => r.querySelector("a")?.textContent?.trim()))).filter(Boolean);
  await entry.click();
  await page.waitForURL(/\/en\/lists\/players\?items=/);
  await page.waitForSelector("ol li span.font-medium");
  const inBuilder = await page.locator("ol li span.font-medium").allTextContents();
  check("builder: opens with the ranking's ten in order", inBuilder.length === 10 && inBuilder.join("|") === ranked.join("|"), `${inBuilder.join(", ")} vs ${ranked.join(", ")}`);

  // 2. The two starts, from an empty builder.
  await page.getByRole("button", { name: "Clear" }).click();
  check("builder: two starts offered", (await page.getByRole("button", { name: /Start from our top 10/ }).count()) === 1 && (await page.getByRole("button", { name: /Build from scratch/ }).count()) === 1);
  await page.getByRole("button", { name: /Build from scratch/ }).click();
  check("builder: 'from scratch' puts the cursor in the search", await page.evaluate(() => document.activeElement?.getAttribute("role") === "combobox"));
  await page.getByRole("button", { name: /Start from our top 10/ }).click();
  await page.waitForSelector("ol li");

  // 3. Reorder: move the second name to the top, then share.
  const before = await page.locator("ol li span.font-medium").allTextContents();
  await page.getByRole("button", { name: `Move up: ${before[1]}` }).click();
  await page.getByRole("button", { name: /See and share my list/ }).click();
  await page.waitForURL(/\/en\/lists\/players\/[a-z0-9.-]+$/);
  const shared = page.url();
  const expected = [before[1], before[0], ...before.slice(2)];
  check("shared: the reordered list is in the address and on the page", (await names(page)).join("|") === expected.join("|"), (await names(page)).join(", "));
  check("shared: columns say whose order and whose grades", (await page.getByText("Reader's order").count()) > 0 && (await page.getByText(/Football Bible · our grade/i).count()) > 0);

  // 4. Copy link, with feedback.
  await page.getByRole("button", { name: "Copy link" }).click();
  check("shared: Copy link confirms", await page.getByRole("button", { name: /Link copied/ }).waitFor({ timeout: 3000 }).then(() => true, () => false));
  const clip = await page.evaluate(() => navigator.clipboard.readText()).catch(() => null);
  check("shared: the copied text is the list's address", clip === shared, String(clip));
  await page.reload({ waitUntil: "load" });
  check("shared: same after a reload", (await names(page)).join("|") === expected.join("|"));
  await context.close();

  // 5. A fresh session, no storage, and in Spanish.
  for (const [label, url] of [["fresh session", shared], ["Spanish", shared.replace("/en/", "/es/")]]) {
    const fresh = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
    const res = await fresh.goto(url, { waitUntil: "load" });
    check(`shared: opens in a ${label}`, res.status() === 200 && (await names(fresh)).join("|") === expected.join("|"), `${res.status()} ${(await names(fresh)).join(", ")}`);
    if (label === "Spanish") check("shared: Spanish wording", (await fresh.getByText("Orden del lector").count()) > 0 && (await fresh.getByRole("button", { name: "Copiar enlace" }).count()) === 1);
    const robots = await fresh.locator('meta[name="robots"]').getAttribute("content");
    check(`shared (${label}): kept out of the search index`, /noindex/.test(robots ?? ""), String(robots));
    const image = await fresh.locator('meta[property="og:image"]').getAttribute("content").catch(() => null);
    const card = await fresh.locator('meta[name="twitter:card"]').getAttribute("content").catch(() => null);
    // The address is written for the production site; when checking another build, ask that build for it.
    const img = image ? await fetch(image.replace(/^https?:\/\/[^/]+/, new URL(base).origin)) : null;
    check(`shared (${label}): preview image`, Boolean(img && img.status === 200 && (img.headers.get("content-type") ?? "").startsWith("image/")) && card === "summary_large_image", `${image} ${img?.status} ${card}`);
    await fresh.close();
  }

  // 6. A name that cannot be found, and an old address that has moved.
  const odd = await (await browser.newContext()).newPage();
  const res = await odd.goto(`${base}/en/lists/clubs/real-madrid.fc-wageningen.no-such-club-xyz.barcelona`, { waitUntil: "load" });
  const kept = await names(odd);
  check("unavailable entry: page still opens and the rest keep their order", res.status() === 200 && kept.length === 3 && kept[0] === "Real Madrid" && kept[2] === "Barcelona", `${res.status()} ${kept.join(", ")}`);
  check("old address: followed to the club's current page", /Wageningen/.test(kept[1] ?? ""), kept[1]);
  check("unavailable entry: the page says one was left out", (await odd.getByText(/1 name in this link could not be found/).count()) === 1);
  const none = await odd.goto(`${base}/en/lists/players/no-one-a.no-one-b.no-one-c`, { waitUntil: "load" });
  check("nothing resolvable: a not-found page, not an empty list", (none.status() === 404 || (await odd.locator('meta[name="robots"][content*="noindex"]').count()) > 0) && (await odd.locator("ol.card").count()) === 0, String(none.status()));

  // 7. The entry point on a comparison.
  await odd.goto(`${base}/en/compare/players/lionel-messi-vs-cristiano-ronaldo`, { waitUntil: "load" });
  check("comparison: entry point to the builder", (await odd.getByRole("link", { name: /Make your own top 10/ }).count()) >= 1);

  await browser.close();
  if (failed) { console.error(`${failed} list check(s) failed`); process.exit(1); }
  console.log("lists: all checks passed");
})();
