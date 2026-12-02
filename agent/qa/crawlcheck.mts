/**
 * CRAWLER / VERIFICATION CHECK - part of the live page check (pagecheck.mts), as done by hand for the Google Ads
 * "phone number on the verification URL must match" ticket: is a given text / phone number really on the published page
 * the way Google's crawlers see it?
 *   - raw HTML (no JavaScript) as Chrome, Googlebot and AdsBot-Google: HTTP status, size, identical or not
 *   - each term: in the raw HTML, in the page TEXT without JavaScript, in tel: / WhatsApp links
 *   - rendered (desktop + mobile): is the text visible, or hidden (display:none / visibility / opacity) - and by what
 *   - robots: robots.txt rules for Googlebot / AdsBot, X-Robots-Tag header, <meta name="robots|googlebot">
 *   - the domain root (often the "verification URL"): status and whether the term is there
 * READ-ONLY: GET requests + headless page loads of PUBLIC urls. Phone numbers are masked (last 4 digits) in the facts
 * text that goes to a model; the full value stays in code.
 */
import https from 'node:https';
import http from 'node:http';

export interface TermFacts { term: string; label: string; rawCount: number; inText: boolean; textSnippet?: string; inTel: boolean; inWhatsApp: boolean;
  rendered: { device: string; visible: boolean; hiddenBy?: string; top?: number }[]; rootHas?: boolean }
export interface CrawlFacts {
  url: string; fetches: { agent: string; status: number; bytes: number; finalUrl: string; xRobots?: string; cache?: string }[]; sameForCrawlers: boolean;
  robotsTxt: { status: number; blocksPath: string[] }; metaRobots: string[]; root: { url: string; status: number; title?: string }; terms: TermFacts[]; iframes: string[]; error?: string;
}

const AGENTS: [string, string][] = [
  ['Chrome', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'],
  ['Googlebot', 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'],
  ['AdsBot-Google', 'AdsBot-Google (+http://www.google.com/adsbot.html)'],
];

/** GET following redirects (max 5), with a time limit. */
function get(u: string, ua: string, timeoutMs = 30000, hops = 0): Promise<{ status: number; body: string; headers: http.IncomingHttpHeaders; finalUrl: string }> {
  return new Promise((resolve, reject) => {
    const lib = u.startsWith('https:') ? https : http;
    const req = lib.get(u, { headers: { 'user-agent': ua, accept: 'text/html,*/*' }, timeout: timeoutMs }, (res) => {
      const loc = res.headers.location;
      if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && loc && hops < 5) { res.resume(); resolve(get(new URL(loc, u).href, ua, timeoutMs, hops + 1)); return; }
      const chunks: Buffer[] = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => resolve({ status: res.statusCode || 0, body: Buffer.concat(chunks).toString('utf8'), headers: res.headers, finalUrl: u }));
    });
    req.on('timeout', () => req.destroy(new Error(`timed out after ${timeoutMs / 1000}s`)));
    req.on('error', reject);
  });
}

/** Phone numbers in a ticket (Indian +91 / 10-digit mobile, or any +CC number) -> digits to look for. */
export function phonesIn(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(/(?:\+\s?\d{1,3}[\s-]?)?(?:\(?\d{2,5}\)?[\s-]?){2,4}\d{2,5}/g)) {
    // not a case / ticket / order / project number
    if (/(case|ticket|order|id|#|no\.?)\s*[:#-]?\s*$/i.test(text.slice(Math.max(0, (m.index || 0) - 12), m.index))) continue;
    const d = m[0].replace(/\D/g, '');
    if (d.length >= 10 && d.length <= 13) out.add(d.length > 10 && d.startsWith('91') ? d.slice(-10) : d);
  }
  return [...out].slice(0, 3);
}
/** a phone number shown to a model: last 4 digits only */
export const maskTerm = (t: string) => (/^\d{8,}$/.test(t) ? `number ending ${t.slice(-4)}` : `"${t.slice(0, 60)}"`);
/** digits may be split by spaces / dashes / dots / brackets on the page */
const termRe = (t: string, flags = 'g') => (/^\d{6,}$/.test(t) ? new RegExp(t.split('').join('[\\s\\-.()]*'), flags) : new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+'), flags + 'i'));
const pageText = (h: string) => h.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');

/** robots.txt: the Disallow rules (for *, Googlebot, AdsBot-Google) that match this path */
function robotsBlocks(txt: string, pathname: string): string[] {
  const out: string[] = []; let agents: string[] = []; let lastWasAgent = false;
  for (const raw of txt.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim(); if (!line) continue;
    const [k, ...rest] = line.split(':'); const v = rest.join(':').trim(); const key = k.trim().toLowerCase();
    if (key === 'user-agent') { if (!lastWasAgent) agents = []; agents.push(v.toLowerCase()); lastWasAgent = true; continue; }
    lastWasAgent = false;
    if (key === 'disallow' && v && agents.some((a) => a === '*' || a.includes('googlebot') || a.includes('adsbot')) && pathname.startsWith(v.replace(/\*.*$/, ''))) out.push(`${agents.join(',')}: Disallow ${v}`);
  }
  return out;
}

export async function crawlCheck(url: string, terms: string[], log: (s: string) => void = () => {}): Promise<CrawlFacts> {
  const u = new URL(url);
  const f: CrawlFacts = { url, fetches: [], sameForCrawlers: false, robotsTxt: { status: 0, blocksPath: [] }, metaRobots: [], root: { url: u.origin + '/', status: 0 }, terms: [], iframes: [] };
  const bodies: string[] = [];
  try {
    for (const [name, ua] of AGENTS) {
      log(`crawler view: ${name}`);
      const r = await get(url, ua);
      bodies.push(r.body);
      f.fetches.push({ agent: name, status: r.status, bytes: Buffer.byteLength(r.body), finalUrl: r.finalUrl, xRobots: r.headers['x-robots-tag'] ? String(r.headers['x-robots-tag']) : undefined, cache: String(r.headers['cf-cache-status'] || r.headers['x-cache'] || '') || undefined });
    }
    f.sameForCrawlers = bodies.every((b) => b === bodies[0]);
    const html = bodies[1] || bodies[0] || '';
    f.metaRobots = [...html.matchAll(/<meta[^>]+name=["'](robots|googlebot|adsbot-google)["'][^>]*>/gi)].map((m) => `${m[1]}: ${(m[0].match(/content=["']([^"']*)/i) || [])[1] || ''}`);
    try { const rt = await get(u.origin + '/robots.txt', AGENTS[1][1], 15000); f.robotsTxt.status = rt.status; if (rt.status === 200 && !/<html/i.test(rt.body)) f.robotsTxt.blocksPath = robotsBlocks(rt.body, u.pathname); } catch { /* no robots.txt */ }
    let rootBody = '';
    try { const rr = await get(f.root.url, AGENTS[1][1], 20000); f.root.status = rr.status; rootBody = rr.body; f.root.title = (rr.body.match(/<title>([^<]*)/i) || [])[1]?.trim(); } catch { /* root not reachable */ }
    const text = pageText(html);
    for (const t of terms) {
      const tf: TermFacts = { term: t, label: maskTerm(t), rawCount: (html.match(termRe(t)) || []).length, inText: termRe(t, '').test(text), inTel: false, inWhatsApp: false, rendered: [] };
      const tm = text.match(termRe(t, '')); if (tm && tm.index !== undefined) tf.textSnippet = text.slice(Math.max(0, tm.index - 40), tm.index).trim().slice(-40);
      if (/^\d+$/.test(t)) {
        const digitsOf = (re: RegExp) => [...html.matchAll(re)].map((m) => m[1].replace(/\D/g, ''));
        tf.inTel = digitsOf(/href=["']tel:([^"']*)/gi).some((d) => d.endsWith(t));
        tf.inWhatsApp = digitsOf(/(?:wa\.me\/|api\.whatsapp\.com\/send\?phone=|whatsapp:\/\/send\?phone=)([\d+\-\s]+)/gi).some((d) => d.endsWith(t));
      }
      tf.rootHas = rootBody ? termRe(t, '').test(rootBody) : undefined;
      f.terms.push(tf);
    }
    // rendered: visible or hidden, desktop + mobile
    const { chromium, devices } = await import('@playwright/test');
    const b = await chromium.launch({ headless: true });
    try {
      for (const [device, opts] of [['desktop', { viewport: { width: 1366, height: 900 } }], ['mobile', { ...devices['Pixel 7'] }]] as const) {
        log(`rendered view: ${device}`);
        const ctx = await b.newContext({ ...opts, storageState: { cookies: [], origins: [] } });
        try {
          const p = await ctx.newPage();
          await p.goto(url, { waitUntil: 'networkidle', timeout: 45000 }).catch(() => { /* measured as loaded */ });
          await p.waitForTimeout(2500);
          if (!f.iframes.length) f.iframes = await p.evaluate(() => Array.from(document.querySelectorAll('iframe')).map((x) => { try { return new URL((x as HTMLIFrameElement).src).host; } catch { return ''; } }).filter(Boolean));
          for (const tf of f.terms) {
            const r = await p.evaluate((src) => {
              const rx = new RegExp(src, 'i'); const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n: Node | null;
              while ((n = w.nextNode())) {
                if (!rx.test(n.textContent || '')) continue;
                const el = n.parentElement as HTMLElement; let hiddenBy = '';
                for (let x: HTMLElement | null = el; x; x = x.parentElement) { const s = getComputedStyle(x); if (s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) === 0) { hiddenBy = `<${x.tagName.toLowerCase()}${x.className ? ` class="${String(x.className).slice(0, 40)}"` : ''}> ${s.display === 'none' ? 'display:none' : s.visibility === 'hidden' ? 'visibility:hidden' : 'opacity:0'}`; break; } }
                const rc = el.getBoundingClientRect();
                return { visible: !hiddenBy && rc.width > 0 && rc.height > 0, hiddenBy: hiddenBy || (rc.width === 0 || rc.height === 0 ? 'zero size' : ''), top: Math.round(rc.top + scrollY) };
              }
              return null;
            }, termRe(tf.term, '').source);
            tf.rendered.push(r ? { device, visible: r.visible, hiddenBy: r.hiddenBy || undefined, top: r.top } : { device, visible: false, hiddenBy: 'not in the rendered text' });
          }
        } finally { await ctx.close(); }
      }
    } finally { await b.close(); }
  } catch (e) { f.error = (e as Error).message; }
  return f;
}

/** facts as plain lines (terms masked) for the report */
export function crawlFactsText(c: CrawlFacts): string {
  const L: string[] = [`  CRAWLER / VERIFICATION CHECK for ${c.url}`];
  if (c.error) { L.push(`    error: ${c.error}`); return L.join('\n'); }
  L.push(`    raw HTML (no JavaScript): ${c.fetches.map((x) => `${x.agent} HTTP ${x.status}, ${Math.round(x.bytes / 1024)} KB${x.cache ? `, cache ${x.cache}` : ''}${x.xRobots ? `, X-Robots-Tag "${x.xRobots}"` : ''}`).join('; ')}; ${c.sameForCrawlers ? 'crawlers get exactly the same HTML as a browser' : 'crawlers get DIFFERENT HTML from a browser'}`);
  L.push(`    robots.txt: ${c.robotsTxt.status === 200 ? (c.robotsTxt.blocksPath.length ? `BLOCKS this page (${c.robotsTxt.blocksPath.join('; ')})` : 'present, does not block this page') : `HTTP ${c.robotsTxt.status || 'none'} (no robots.txt = nothing blocked)`}`);
  L.push(`    meta robots on the page: ${c.metaRobots.length ? c.metaRobots.join('; ') : 'none'}`);
  L.push(`    domain root ${c.root.url}: HTTP ${c.root.status}${c.root.title ? ` ("${c.root.title}")` : ''}`);
  if (c.iframes.length) L.push(`    iframes: ${c.iframes.join(', ')}`);
  for (const t of c.terms) {
    L.push(`    ${t.label}: ${t.rawCount} time(s) in the raw HTML; as page TEXT without JavaScript: ${t.inText ? `yes${t.textSnippet ? ` (after "${t.textSnippet}")` : ''}` : 'NO'}; in a tel: link: ${t.inTel ? 'yes' : 'no'}; in a WhatsApp link: ${t.inWhatsApp ? 'yes' : 'no'}; on the domain root: ${t.rootHas === undefined ? 'not checked' : t.rootHas ? 'yes' : 'no'}`);
    L.push(`      rendered: ${t.rendered.map((r) => `${r.device} ${r.visible ? `VISIBLE (at ${r.top}px)` : `NOT visible (${r.hiddenBy || '?'})`}`).join('; ')}`);
  }
  return L.join('\n');
}
