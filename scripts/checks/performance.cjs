/**
 * Lab performance check: loads three pages in a headless browser on a throttled phone profile and reports
 * what the first visit costs. These are lab figures from one machine, not field data from real visitors.
 * Usage: node scripts/checks/performance.cjs [https://football-bible.vercel.app]
 */
const { chromium } = require("playwright");

const base = process.argv[2] ?? "https://football-bible.vercel.app";
const PAGES = ["/en", "/en/players/lionel-messi", "/en/compare/clubs/real-madrid-vs-barcelona"];

(async () => {
  const browser = await chromium.launch();
  for (const path of PAGES) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, userAgent: "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Mobile Safari/537.36" });
    const page = await context.newPage();
    // A mid-range phone on a fast 4G connection: 4x slower CPU, 9 Mbps down, 150 ms round trip.
    const cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: (9 * 1024 * 1024) / 8, uploadThroughput: (2 * 1024 * 1024) / 8 });
    let bytes = 0, requests = 0, images = 0, imageBytes = 0;
    page.on("response", async (r) => {
      const size = Number(r.headers()["content-length"] ?? 0);
      requests++; bytes += size;
      if (r.request().resourceType() === "image") { images++; imageBytes += size; }
    });
    await page.addInitScript(() => {
      window.__lcp = 0; window.__cls = 0;
      new PerformanceObserver((list) => { for (const e of list.getEntries()) window.__lcp = e.startTime; }).observe({ type: "largest-contentful-paint", buffered: true });
      new PerformanceObserver((list) => { for (const e of list.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: "layout-shift", buffered: true });
    });
    await page.goto(base + path, { waitUntil: "load", timeout: 120000 });
    await page.waitForTimeout(2500);
    const m = await page.evaluate(() => {
      const nav = performance.getEntriesByType("navigation")[0];
      return { ttfb: Math.round(nav.responseStart), dom: Math.round(nav.domContentLoadedEventEnd), load: Math.round(nav.loadEventEnd), lcp: Math.round(window.__lcp), cls: Number(window.__cls.toFixed(3)), nodes: document.querySelectorAll("*").length, html: Math.round(nav.encodedBodySize / 1024) };
    });
    console.log(`${path}: first byte ${m.ttfb} ms | largest paint ${m.lcp} ms | load ${m.load} ms | layout shift ${m.cls} | HTML ${m.html} KB | ${requests} requests, ${Math.round(bytes / 1024)} KB | ${images} images, ${Math.round(imageBytes / 1024)} KB | ${m.nodes} elements`);
    await context.close();
  }
  await browser.close();
})();
