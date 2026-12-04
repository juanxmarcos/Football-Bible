/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require('playwright');
// Every kind of page must open as itself in the other language and come back to where it started.
const base = process.argv[2] || process.env.SITE_URL || 'https://football-bible.vercel.app';
const pages = [
  '/en/compare/players/lionel-messi-vs-cristiano-ronaldo', '/en/competitions/world-cup/winners',
  '/en/compare/clubs/real-madrid-vs-barcelona',
  '/en/compare/national-teams/brazil-vs-argentina',
  '/en/players/lionel-messi', '/en/clubs/real-madrid', '/en/national-teams/brazil',
  '/en/competitions/world-cup/2022', '/en/competitions/la-liga',
  '/en/rankings/players', '/en/rankings/players/overall/active', '/en/rankings/players/honours/champions-league', '/en/rankings/national-teams',
  '/en/lists/players/pele.lionel-messi.diego-maradona.cristiano-ronaldo',
  '/en/lists/national-teams/germany.brazil.spain.argentina',
  '/en/lists/players?items=pele.lionel-messi.diego-maradona',
  '/en/search?q=messi', '/en/coverage', '/en',
];
(async () => {
  const b = await chromium.launch(); const p = await b.newPage(); let bad = 0;
  for (const start of pages) {
    const r0 = await p.goto(base + start, { waitUntil: 'networkidle' });
    const at0 = new URL(p.url()); const from = at0.pathname + at0.search;
    const hop = async (l) => {
      await p.waitForTimeout(300);
      const href = await p.getAttribute(`a[data-language="${l}"]`, 'href');
      await Promise.all([p.waitForURL((u) => u.pathname.startsWith('/' + l)), p.click(`a[data-language="${l}"]`)]);
      await p.waitForLoadState('networkidle');
      const u = new URL(p.url()); const h1 = (await p.textContent('h1').catch(() => '')) || '';
      const nf = await p.locator('meta[name="robots"][content*="noindex"]').count();
      const status = (await p.request.get(p.url())).status();
      return { href, at: u.pathname + u.search, h1: h1.trim().slice(0, 50), status, nf };
    };
    const es = await hop('es'); const order = await p.$$eval('ol li a, ol li', (n) => n.slice(0, 4).map((x) => x.textContent.trim().slice(0, 18)));
    const en = await hop('en');
    const ok = en.at === from && es.status === 200 && r0.status() === 200;
    if (!ok) bad++;
    console.log(ok ? 'OK  ' : 'FAIL', from, '->', es.at, `[${es.h1}]`, '->', en.at, start.includes('/lists/') && !start.includes('?') ? JSON.stringify(order) : '');
  }
  await b.close(); process.exit(bad ? 1 : 0);
})();
