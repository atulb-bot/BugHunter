/**
 * TRACKING TAG CHECK - part of the live page check (pagecheck.mts), as done by hand for the Google Ads "purchase event
 * always sends the same value / transaction ID, no email / phone for Enhanced Conversions" ticket.
 *   - the page's tags: GTM containers, Google Ads (AW-) and GA4 (G-) ids, Meta Pixel ids
 *   - hard-coded gtag('event', 'conversion' | 'purchase', {...}) / fbq('track', 'Purchase', {...}) snippets and whether their
 *     value / transaction_id / currency are FIXED numbers / strings (the classic cause of "always the same value")
 *   - each GTM container (published gtm.js, public): its Google Ads conversion tags - where value / order id / currency
 *     come from (a dataLayer variable such as eventModel.value, a URL query, a constant...) and the Enhanced Conversions
 *     user-data mode (automatic page scan / manual / code)
 *   - what FlexiFunnels gives a Thank You page: ff_amount, ff_currency, ff_order_id... in its address (verified on test
 *     orders), never the buyer's email / phone
 * READ-ONLY: GET requests of public pages and the public gtm.js files.
 */
import https from 'node:https';

export interface ConvTag { kind: string; conversion: string; value: string; orderId: string; currency: string; userData: string; fires: string }
export interface TagFacts {
  url: string; gtm: string[]; ads: string[]; ga4: string[]; pixels: string[];
  snippets: { code: string; fixedValue?: string; fixedOrderId?: string; fixedCurrency?: string }[];
  containers: { id: string; ok: boolean; ads: string[]; conversionTags: ConvTag[]; error?: string }[];
  error?: string;
}

function get(u: string, timeoutMs = 30000): Promise<string> {
  return new Promise((resolve, reject) => {
    const req = https.get(u, { headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0 Safari/537.36' }, timeout: timeoutMs }, (res) => {
      if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) { res.resume(); resolve(get(new URL(res.headers.location, u).href, timeoutMs)); return; }
      const c: Buffer[] = []; res.on('data', (x) => c.push(x)); res.on('end', () => resolve(Buffer.concat(c).toString('utf8')));
    });
    req.on('timeout', () => req.destroy(new Error(`timed out after ${timeoutMs / 1000}s`)));
    req.on('error', reject);
  });
}

/** the balanced [...] / {...} starting at `start`, skipping brackets inside strings */
function balanced(s: string, start: number): string {
  const open = s[start], close = open === '[' ? ']' : '}';
  let depth = 0, inStr: string | null = null;
  for (let i = start; i < s.length; i++) {
    const ch = s[i];
    if (inStr) { if (ch === '\\') { i++; continue; } if (ch === inStr) inStr = null; continue; }
    if (ch === '"' || ch === "'") { inStr = ch; continue; }
    if (ch === open) depth++; else if (ch === close && --depth === 0) return s.slice(start, i + 1);
  }
  return '';
}
const arrAfter = (s: string, key: string) => { const i = s.indexOf(`"${key}":[`); if (i < 0) return []; try { return JSON.parse(balanced(s, i + key.length + 3)); } catch { return []; } };

/** a GTM value in words: constant, dataLayer variable, URL query, auto user data... */
function describe(v: unknown, macros: any[], depth = 0): string {
  if (v === undefined || v === null || v === '') return '(not set)';
  if (!Array.isArray(v)) return `FIXED ${JSON.stringify(v)}`;
  if (v[0] === 'escape') return describe(v[1], macros, depth);
  if (v[0] === 'template') return v.slice(1).map((x: unknown) => (typeof x === 'string' ? x : describe(x, macros, depth))).join('');
  if (v[0] === 'macro') {
    const m = macros[v[1]]; if (!m || depth > 2) return `variable #${v[1]}`;
    switch (m.function) {
      case '__v': return `dataLayer "${m.vtp_name}"`;
      case '__u': return m.vtp_component === 'QUERY' ? `URL query "${m.vtp_queryKey}"` : `page URL (${m.vtp_component || 'full'})`;
      case '__c': return `FIXED ${JSON.stringify(m.vtp_value)}`;
      case '__jsm': return 'custom JavaScript variable';
      case '__k': return `cookie "${m.vtp_name}"`;
      case '__d': return `page element (${m.vtp_selectorType || ''} ${m.vtp_elementSelector || m.vtp_elementId || ''})`.trim();
      case '__awec': return `Enhanced Conversions user data: ${m.vtp_mode || '?'} mode${m.vtp_mode === 'AUTO' ? ' (scans the page for an email / phone)' : ''}`;
      case '__e': return 'event name';
      default: return `variable ${m.function}`;
    }
  }
  if (v[0] === 'list' || v[0] === 'map') return v.slice(1).map((x: unknown) => describe(x, macros, depth + 1)).join(', ');
  return JSON.stringify(v).slice(0, 80);
}

async function readContainer(id: string): Promise<TagFacts['containers'][number]> {
  const c: TagFacts['containers'][number] = { id, ok: false, ads: [], conversionTags: [] };
  try {
    const js = await get(`https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(id)}`);
    c.ok = /"resource"/.test(js);
    c.ads = [...new Set(js.match(/AW-\d{6,}/g) || [])];
    const macros = arrAfter(js, 'macros'), tags = arrAfter(js, 'tags'), preds = arrAfter(js, 'predicates'), rules = arrAfter(js, 'rules');
    tags.forEach((t: any, i: number) => {
      if (t.function !== '__awct' && t.function !== '__gaawe') return;
      const ud = (t.vtp_eventSettingsTable || []).slice?.(1)?.find?.((r: any) => Array.isArray(r) && r.includes('user_data'));
      const udVal = ud ? ud[ud.indexOf('parameterValue') + 1] : undefined;
      const fires = rules.filter((r: any[]) => (r.find((x) => x[0] === 'add') || []).slice(1).includes(i))
        .map((r: any[]) => (r.find((x) => x[0] === 'if') || []).slice(1).map((pi: number) => { const p = preds[pi]; return p ? `${describe(p.arg0, macros)} ${String(p.function).replace(/^_/, '')} ${describe(p.arg1, macros)}` : '?'; }).join(' AND ')).join(' | ');
      c.conversionTags.push({ kind: t.function === '__awct' ? 'Google Ads conversion' : 'GA4 event', conversion: t.vtp_conversionId ? `AW-${t.vtp_conversionId}/${t.vtp_conversionLabel || ''}` : String(t.vtp_eventName ? describe(t.vtp_eventName, macros) : ''),
        value: describe(t.vtp_conversionValue, macros), orderId: describe(t.vtp_orderId, macros), currency: describe(t.vtp_currencyCode, macros),
        userData: udVal !== undefined ? describe(udVal, macros) : t.vtp_enableEnhancedConversionsCheckbox ? 'enhanced conversions on (setting)' : 'none', fires: fires || '(no trigger found)' });
    });
  } catch (e) { c.error = (e as Error).message; }
  return c;
}

export async function tagCheck(url: string, log: (s: string) => void = () => {}): Promise<TagFacts> {
  const f: TagFacts = { url, gtm: [], ads: [], ga4: [], pixels: [], snippets: [], containers: [] };
  try {
    log(`tracking tags: ${url}`);
    const h = await get(url);
    f.gtm = [...new Set(h.match(/GTM-[A-Z0-9]{4,}/g) || [])];
    f.ads = [...new Set(h.match(/AW-\d{6,}/g) || [])];
    f.ga4 = [...new Set(h.match(/\bG-[A-Z0-9]{6,}\b/g) || [])];
    f.pixels = [...new Set([...h.matchAll(/fbq\(\s*['"]init['"]\s*,\s*['"](\d{8,})/g)].map((m) => m[1]))];
    // hard-coded conversion / purchase snippets and their fixed values
    for (const m of h.matchAll(/(gtag\(\s*['"]event['"]\s*,\s*['"](conversion|purchase)['"]\s*,\s*\{[\s\S]{0,600}?\}\s*\)|fbq\(\s*['"]track['"]\s*,\s*['"]Purchase['"]\s*,\s*\{[\s\S]{0,400}?\}\s*\))/g)) {
      const code = m[0].replace(/\s+/g, ' ');
      const num = (k: string) => (code.match(new RegExp(`['"]?${k}['"]?\\s*:\\s*([\\d.]+)`)) || [])[1];
      const str = (k: string) => (code.match(new RegExp(`['"]?${k}['"]?\\s*:\\s*['"]([^'"]+)['"]`)) || [])[1];
      f.snippets.push({ code: code.slice(0, 220), fixedValue: num('value'), fixedOrderId: str('transaction_id'), fixedCurrency: str('currency') });
    }
    for (const id of f.gtm.slice(0, 3)) { log(`GTM container ${id}`); f.containers.push(await readContainer(id)); }
  } catch (e) { f.error = (e as Error).message; }
  return f;
}

/** plain lines for the report */
export function tagFactsText(t: TagFacts): string {
  const L = [`  TRACKING TAG CHECK for ${t.url}`];
  if (t.error) { L.push(`    error: ${t.error}`); return L.join('\n'); }
  L.push(`    tags on the page: GTM ${t.gtm.join(', ') || 'none'}; Google Ads ${t.ads.join(', ') || 'none in the HTML'}; GA4 ${t.ga4.join(', ') || 'none'}; Meta Pixel ${t.pixels.join(', ') || 'none'}`);
  if (!t.snippets.length) L.push('    hard-coded conversion / purchase snippets in this page: none');
  for (const s of t.snippets) L.push(`    hard-coded snippet: ${s.code}${s.fixedValue ? ` -> FIXED value ${s.fixedValue}` : ''}${s.fixedOrderId ? `, FIXED transaction_id "${s.fixedOrderId}"` : ''}${s.fixedCurrency ? `, currency "${s.fixedCurrency}"` : ''}`);
  for (const c of t.containers) {
    if (c.error || !c.ok) { L.push(`    GTM ${c.id}: could not be read (${c.error || 'no container data'})`); continue; }
    L.push(`    GTM ${c.id} (published container, Google Ads ${c.ads.join(', ') || 'none'}): ${c.conversionTags.length} conversion tag(s)`);
    for (const x of c.conversionTags) L.push(`      ${x.kind} ${x.conversion}: value <- ${x.value}; order id <- ${x.orderId}; currency <- ${x.currency}; user data <- ${x.userData}; fires when ${x.fires}`);
  }
  L.push('    FlexiFunnels Thank You pages (verified on test orders): the address carries ff_purchase_mode=1, ff_amount (order total incl. bumps), ff_currency, ff_order_id, ff_product_id, ff_og_price, ff_bump_ids, ff_bump_prices - but NOT the buyer\'s email or phone. The product "Conversion API" section is Facebook only.');
  // the fix, written by code from what was measured (the model only quotes it)
  const ads = t.containers.flatMap((c) => c.conversionTags).find((x) => /Google Ads/.test(x.kind));
  const fixed = t.snippets.find((s) => s.fixedValue || s.fixedOrderId);
  if (ads && /eventModel\.value/.test(ads.value) && /purchase/i.test(ads.fires)) {
    L.push(`    SUGGESTED FIX (code): the GTM Ads tag fires on the "purchase" event and takes value / order id / currency FROM that event, so the page that pushes the purchase event (normally the Thank You page) must push the real order values. On a FlexiFunnels Thank You page, replace any fixed purchase snippet${fixed ? ` (e.g. ${fixed.code.slice(0, 80)}…)` : ''} with:`);
    L.push(`      <script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}var q=new URLSearchParams(location.search);if(q.get('ff_order_id')){gtag('event','purchase',{transaction_id:q.get('ff_order_id'),value:parseFloat(q.get('ff_amount')||'0'),currency:q.get('ff_currency')||'INR'});}</script>`);
    if (/AUTO mode/.test(ads.userData)) L.push('      Enhanced Conversions: the tag uses AUTO mode (it looks for an email / phone written on the page). A Thank You page shows neither and its address does not carry them, so nothing is sent. Options: show the buyer\'s email on the Thank You page if the platform can, save email / phone on the checkout page (sessionStorage) and send gtag(\'set\',\'user_data\',{email:…,phone_number:…}) before the purchase event, or switch the tag to "Code" / manual mode with those values - the platform passing ff_email / ff_phone to the Thank You page (as its opt-in forms already do in Conversion API mode) would make this simple.');
  }
  return L.join('\n');
}

/** does a ticket ask about conversion / purchase tracking? */
export const isTrackingTicket = (t?: string) => !!t && /conversion|purchase (event|tag|value)|transaction[ _]?id|enhanced conversions?|gtag|google tag|tag manager|gtm|datalayer|pixel|order value/i.test(t);
