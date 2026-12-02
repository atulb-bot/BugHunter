import * as fs from 'fs';
import * as path from 'path';
import { AUDIT_DIR, store, Finding, PageRecord, hostOf, PLATFORM_HOST_RE } from './wl-audit';

/**
 * WHITE LABEL AUDIT - deliverables from the evidence (Logs/findings.json + Logs/pages.json):
 * Bug_Reports/WL-NNN.md (one per issue per module, same root cause linked), Summary/*.md, Test_Results/Test_Execution_Sheet.csv.
 */
const PRIORITY: Record<Finding['severity'], string> = { Critical: 'P0', High: 'P1', Medium: 'P2', Low: 'P3' };
const SEV_ORDER: Finding['severity'][] = ['Critical', 'High', 'Medium', 'Low'];
const esc = (s: string) => String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
const csv = (s: string) => `"${String(s ?? '').replace(/"/g, '""')}"`;

const IMPACT: Record<string, string> = {
  'FlexiFunnels name': 'The client\'s customers / team see the platform\'s name, so the product is visibly a resold FlexiFunnels account.',
  'Platform product name': 'A platform product name ("Flexi ...") is shown inside the client\'s branded app.',
  'FlexiFunnels logo': 'The platform logo / image is shown inside the client\'s brand.',
  'Incorrect favicon': 'The browser tab shows the wrong (or no) icon for the client\'s app.',
  'Platform domain': 'A link / frame takes the client (or their customer) to a FlexiFunnels address.',
  'Platform redirect': 'The client is moved off their own domain onto a FlexiFunnels address.',
  'Default banner': 'A platform announcement / promotion is shown to the white-label client.',
  'Copyright leak': 'The footer credits FlexiFunnels instead of the client.',
  'Meta / title leak': 'The browser tab, search results or link previews show the platform\'s name.',
  'Responsive': 'Part of the screen is cut off / scrolls sideways on this screen size.',
  'Broken asset': 'An image does not load (broken picture shown).',
};
const FIX: Record<string, string> = {
  'FlexiFunnels name': 'Replace the hard-coded text with the white-label brand name variable (or hide the element for white-label accounts).',
  'Platform product name': 'Use the white-label app names (drop the "Flexi" prefix) like the Apps page already does.',
  'FlexiFunnels logo': 'Serve the white-label logo (brand-asset) instead of the platform asset.',
  'Incorrect favicon': 'Declare the white-label favicon (/brand-asset/favicon) on this screen too.',
  'Platform domain': 'Point the link to the client domain (or a white-label setting), or hide it for white-label accounts.',
  'Platform redirect': 'Keep the flow on the client\'s domain (white-label host) or map the target to the client\'s custom domain.',
  'Default banner': 'Do not show platform announcements / promotions to white-label accounts (or let the agency set their own).',
  'Copyright leak': 'Use the white-label brand name in the footer copyright.',
  'Meta / title leak': 'Use the white-label brand name in <title> / meta / Open Graph tags.',
  'Responsive': 'Fix the element that overflows the viewport on this size.',
  'Broken asset': 'Fix the image address or serve a white-label placeholder.',
};

export function writeReports(appUrl: string) {
  const pages = store.pages();
  // the client brand = what its own login page title says ("Log in - Raj Test" -> "Raj Test")
  const brand = ((pages.find((p) => /\/login/.test(p.finalUrl) && / - /.test(p.title))?.title || '').split(' - ').pop() || '').trim();
  const ownLogo = new Set<string>();
  // one page reached two ways (Apps -> Launch and the crawler) = one module: the app's name wins
  const appByUrl = new Map<string, string>(); for (const f of store.findings()) if (f.app) appByUrl.set(f.url.replace(/[?#].*$/, ''), f.app);
  const findings = store.findings().map((f) => {
    const g = { ...f };
    const app = appByUrl.get(f.url.replace(/[?#].*$/, '')); if (app) { g.module = app; g.app = app; }
    // a link whose text IS a platform address = a domain leak (not also a "name" leak)
    if (g.type === 'FlexiFunnels name' && /^https?:\/\//.test(g.text)) { g.type = 'Platform domain'; g.severity = 'Medium'; }
    g.signature = `${g.type}|${(g.detail && g.type !== 'FlexiFunnels name' ? g.detail : g.text).replace(/\?.*$/, '').replace(/\d+/g, '#').slice(0, 120).toLowerCase()}`;
    return g;
  }).filter((f) => !/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test((f.text || '').trim()))
  // the CLIENT's own logo (its alt text = the client brand) only stored on the platform's image server: the client sees
  // their own logo - a technical observation, not a branding leak
  .filter((f) => { const own = f.type === 'FlexiFunnels logo' && !!brand && (f.text || '').trim().toLowerCase() === brand.toLowerCase(); if (own) ownLogo.add(f.detail.replace(/\?.*$/, '')); return !own; }) // a signed-in user's own email = their data
  .filter((f, i, all) => all.findIndex((x) => x.module === f.module && x.signature === f.signature && x.url === f.url && x.viewport === f.viewport && x.browser === f.browser) === i);
  const sum = (d: string) => path.join(AUDIT_DIR, 'Summary', d);
  // ---- bugs: one per (module, signature); root cause = same signature in several modules
  const groups = new Map<string, Finding[]>();
  for (const f of findings) { const k = `${f.module}||${f.signature}`; groups.set(k, [...(groups.get(k) || []), f]); }
  const rcBySig = new Map<string, string>(); let rc = 0;
  const sigModules = new Map<string, Set<string>>(); for (const f of findings) sigModules.set(f.signature, new Set([...(sigModules.get(f.signature) || []), f.module]));
  for (const [sig, mods] of sigModules) if (mods.size > 1) rcBySig.set(sig, `RC-${String(++rc).padStart(2, '0')}`);
  const bugs = [...groups.values()].map((fs_) => { const top = fs_.slice().sort((a, b) => SEV_ORDER.indexOf(a.severity) - SEV_ORDER.indexOf(b.severity))[0]; return { top, all: fs_ }; })
    .sort((a, b) => SEV_ORDER.indexOf(a.top.severity) - SEV_ORDER.indexOf(b.top.severity) || a.top.module.localeCompare(b.top.module));
  for (const f of fs.readdirSync(path.join(AUDIT_DIR, 'Bug_Reports'))) fs.unlinkSync(path.join(AUDIT_DIR, 'Bug_Reports', f));
  const bugRows: { id: string; sev: string; pri: string; module: string; title: string; url: string; type: string; rc: string }[] = [];
  bugs.forEach((b, i) => {
    const id = `WL-${String(i + 1).padStart(3, '0')}`; const f = b.top; const urls = [...new Set(b.all.map((x) => x.url))];
    const rec = pages.find((p) => p.finalUrl === f.url || p.url === f.url);
    const title = `${f.type}: ${(f.text || f.detail).slice(0, 70)}${(f.text || f.detail).length > 70 ? '…' : ''}`;
    const rcId = rcBySig.get(f.signature) || '';
    const md = `**Bug ID:** ${id}
**Reported by:** Atul
**Module:** ${f.module}
**Application:** ${f.app || f.module}
**Page/URL:** ${urls.slice(0, 5).join('  ·  ')}${urls.length > 5 ? ` (+${urls.length - 5} more)` : ''}
**Issue Title:** ${title}
**Severity:** ${f.severity}
**Priority:** ${PRIORITY[f.severity]}

**Environment:**
- White Label account: ${appUrl.replace(/\/$/, '')} (client brand as configured)
- Browser: ${[...new Set(b.all.map((x) => x.browser))].join(', ')}
- Screen resolution: ${[...new Set(b.all.map((x) => x.viewport))].join(', ')}

**Preconditions:** ${f.phase.startsWith('P1') ? 'Logged out (fresh browser).' : 'Logged in to the white-label client account.'}

**Steps to Reproduce:**
1. ${f.phase.startsWith('P1') ? 'Open a fresh browser (not logged in).' : `Log in at ${appUrl.replace(/\/$/, '')}/login with the white-label test account.`}
2. Open ${f.url}${f.app ? ` (Apps -> ${f.app})` : ''}.
3. Look at: ${f.where}${f.detail ? ` (${f.detail.slice(0, 160)})` : ''}.

**Expected Result:** Only the client's own brand (name, logo, favicon, domain) is visible; no FlexiFunnels name, logo, domain, banner or promotion.

**Actual Result:** ${f.type} - "${(f.text || f.detail).slice(0, 300)}"${b.all.length > 1 ? ` (seen ${b.all.length} times on this module)` : ''}.

**Branding Leak Type:** ${f.type}

**Screenshot / Video Evidence:** ${[f.elementShot, f.shot].filter(Boolean).map((s) => `WhiteLabel_Audit/${s}`).join('  ·  ')}

**Console / Network Evidence:** ${rec ? `${rec.consoleErrors.length ? `console errors: ${rec.consoleErrors.slice(0, 3).join(' | ')}` : 'no console errors'}; ${rec.technical.length ? `platform requests: ${rec.technical.slice(0, 4).join(' | ')}` : 'no platform requests'}` : '-'}

**Impact on White Label Client:** ${IMPACT[f.type] || ''}

**Suggested Fix:** ${FIX[f.type] || ''}${rcId ? `\n\n**Suspected common root cause:** ${rcId} - the same leak appears on: ${[...(sigModules.get(f.signature) || [])].join(', ')}` : ''}

**Retest Status:** Not Retested.
`;
    fs.writeFileSync(path.join(AUDIT_DIR, 'Bug_Reports', `${id}_${f.module.replace(/\W+/g, '_')}_${f.type.replace(/\W+/g, '_')}.md`), md);
    bugRows.push({ id, sev: f.severity, pri: PRIORITY[f.severity], module: f.module, title, url: urls[0], type: f.type, rc: rcId });
  });
  // ---- counts
  const real = pages.filter((p) => p.status !== 'BLOCKED');
  const apps = [...new Set(pages.filter((p) => p.phase.startsWith('P4')).map((p) => p.app || p.module))];
  const emailScreens = pages.filter((p) => p.phase.startsWith('P6') && p.status !== 'BLOCKED');
  const bannerTexts = [...new Set(pages.flatMap((p) => p.banners))];
  const urls = [...new Set(real.map((p) => p.finalUrl))];
  const blocked = pages.filter((p) => p.status === 'BLOCKED');
  const bySev = (s: string) => bugRows.filter((b) => b.sev === s);
  const high = bySev('Critical').length + bySev('High').length;
  const importantBlocked = blocked.some((b) => /P4|P5|P6/.test(b.phase));
  const verdict = high ? 'FAIL - critical / high-impact branding leaks remain' : importantBlocked ? 'INCOMPLETE - important areas could not be tested (see blocked list)' : bugRows.length ? 'CONDITIONAL PASS - only low / medium issues remain' : 'PASS';
  fs.writeFileSync(sum('A_Executive_Summary.md'), `# White label audit - executive summary
App: ${appUrl} · generated ${new Date().toISOString()}

| Item | Count |
|---|---|
| Applications inspected | ${apps.length} (${apps.join(', ')}) |
| Pages / screens inspected | ${real.length} |
| Email screens / templates inspected | ${emailScreens.length} |
| Banners / popups seen | ${bannerTexts.length} |
| URLs inspected | ${urls.length} |
| Test scenarios executed | ${pages.length} |
| Passed | ${pages.filter((p) => p.status === 'PASS').length} |
| Failed | ${pages.filter((p) => p.status === 'FAIL').length} |
| Blocked | ${blocked.length} |
| Confirmed bugs | ${bugRows.length} (Critical ${bySev('Critical').length}, High ${bySev('High').length}, Medium ${bySev('Medium').length}, Low ${bySev('Low').length}) |

**Production readiness: ${verdict}**
`);
  fs.writeFileSync(sum('B_Branding_Leak_Report.md'), `# Branding leak report\n\n| Bug | Severity | Module | Type | What | URL |\n|---|---|---|---|---|---|\n${bugRows.filter((b) => !/Responsive|Broken/.test(b.type)).map((b) => `| ${b.id} | ${b.sev} | ${esc(b.module)} | ${b.type} | ${esc(b.title)} | ${b.url} |`).join('\n') || '| - | - | - | - | none found | - |'}\n`);
  fs.writeFileSync(sum('C_Banner_Popup_Report.md'), `# Banner and popup report\n\n## Banner / popup bugs\n${bugRows.filter((b) => b.type === 'Default banner').map((b) => `- ${b.id} (${b.sev}) ${esc(b.module)}: ${esc(b.title)}`).join('\n') || '- none'}\n\n## Every banner / popup / dialog seen (${bannerTexts.length})\n${bannerTexts.map((t) => `- ${esc(t.slice(0, 200))}`).join('\n') || '- none'}\n`);
  const appRows = apps.map((a) => { const ps = pages.filter((p) => p.phase.startsWith('P4') && (p.app || p.module) === a); const bs = bugRows.filter((b) => b.module === a); return `| ${esc(a)} | ${ps.some((p) => p.status === 'BLOCKED') ? 'BLOCKED' : bs.length ? 'FAIL' : 'PASS'} | ${ps.length} | ${[...new Set(ps.map((p) => hostOf(p.finalUrl)).filter(Boolean))].join(', ')} | ${bs.map((b) => b.id).join(', ') || '-'} | ${esc(ps.find((p) => p.note)?.note || '')} |`; });
  fs.writeFileSync(sum('D_Application_Report.md'), `# Application-wise report\n\n| Application | Status | Screens | Domain(s) | Bugs | Note |\n|---|---|---|---|---|---|\n${appRows.join('\n') || '| - | - | - | - | - | - |'}\n\n## Dashboard modules\n| Module | Screens | Bugs |\n|---|---|---|\n${[...new Set(pages.filter((p) => !p.phase.startsWith('P4')).map((p) => p.module))].map((m) => `| ${esc(m)} | ${pages.filter((p) => p.module === m).length} | ${bugRows.filter((b) => b.module === m).map((b) => b.id).join(', ') || '-'} |`).join('\n')}\n`);
  fs.writeFileSync(sum('E_Email_Branding_Report.md'), `# Email branding report\n\n| Screen | Status | Findings |\n|---|---|---|\n${pages.filter((p) => p.phase.startsWith('P6')).map((p) => `| ${esc(p.url)} | ${p.status} | ${p.findings}${p.note ? ` - ${esc(p.note)}` : ''} |`).join('\n')}\n\nSent emails (sender, reply-to, subject, links in a real inbox) were NOT triggered: that needs explicit approval and a safe inbox. Only the templates / settings shown in the app were inspected.\n`);
  const hosts = [...new Set(real.map((p) => hostOf(p.finalUrl)).filter(Boolean))];
  const tech = [...new Set(real.flatMap((p) => p.technical.map((t) => hostOf(t.split(' ')[1] || ''))).filter(Boolean))];
  fs.writeFileSync(sum('F_Domain_URL_Report.md'), `# Domain and URL report\n\n## Domains the client landed on\n${hosts.map((h) => `- ${h}${PLATFORM_HOST_RE.test(h) ? '  **<- platform domain**' : ''}`).join('\n')}\n\n## Domain / redirect bugs\n${bugRows.filter((b) => /domain|redirect/i.test(b.type)).map((b) => `- ${b.id} (${b.sev}) ${esc(b.module)}: ${esc(b.title)} - ${b.url}`).join('\n') || '- none'}\n\n## Technical (not visible) platform hosts loaded in the background - observations, not bugs\n${tech.map((h) => `- ${h}`).join('\n') || '- none'}\n`);
  const sheet = ['Test case ID,Module,Test scenario,Preconditions,Execution steps,Expected result,Actual result,Status,Evidence,Bug ID'];
  pages.forEach((p, i) => { const bs = bugRows.filter((b) => b.url === p.finalUrl || b.url === p.url).map((b) => b.id).join(' '); sheet.push([`TC-${String(i + 1).padStart(3, '0')}`, p.module, `${p.phase}: ${p.url} (${p.viewport}, ${p.browser})`, p.phase.startsWith('P1') ? 'Logged out' : 'Logged in (white-label account)', `Open ${p.url}; scan text, titles, images, favicon, links, banners`, 'Client brand only', p.status === 'BLOCKED' ? `BLOCKED: ${p.note}` : p.findings ? `${p.findings} finding(s)` : 'No branding leak', p.status, p.shot ? `WhiteLabel_Audit/${p.shot}` : '', bs].map(csv).join(',')); });
  fs.writeFileSync(path.join(AUDIT_DIR, 'Test_Results', 'Test_Execution_Sheet.csv'), sheet.join('\n'));
  fs.writeFileSync(sum('H_Priority_Bug_Summary.md'), `# Priority-wise bug summary\n\n${SEV_ORDER.map((s) => `## ${s} (${bySev(s).length})\n${bySev(s).map((b) => `- ${b.id} [${b.pri}] ${esc(b.module)} - ${esc(b.title)}${b.rc ? ` (${b.rc})` : ''}`).join('\n') || '- none'}`).join('\n\n')}\n`);
  fs.writeFileSync(sum('I_Production_Readiness.md'), `# Production readiness\n\n**${verdict}**\n\n## Blocked / not tested\n${blocked.map((b) => `- ${b.phase}: ${b.url} - ${b.note}`).join('\n') || '- none'}\n\n## Observations (not bugs)\n${[...ownLogo].map((u) => `- The client's own logo ("${brand}") is served from the platform image server (${u}) - not visible to the client.`).join('\n')}${ownLogo.size ? '\n' : ''}- Platform scripts / styles loaded in the background from: ${tech.join(', ') || 'none'} (not visible to the client).\n- Console errors on ${real.filter((p) => p.consoleErrors.length).length} screen(s); failed requests on ${real.filter((p) => p.failedRequests.length).length} screen(s) - see Logs/pages.json.\n`);
  fs.writeFileSync(path.join(AUDIT_DIR, 'Logs', 'bugs.json'), JSON.stringify(bugRows, null, 1));
  store.progress();
}
