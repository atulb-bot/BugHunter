/**
 * BUILD THE TEAM EDITION - a separate copy of this project for the team, WITHOUT the admin-only features:
 * no AI assistant (BugHunter), no QA Lab, no MCP / agent code, no custom scripts, no white-label module, no saved /
 * generated tests. The team runs Main suite flows and tests by hand; every run and bug they report is sent to the
 * admin's dashboard (Settings -> Team sync on the admin side).
 *
 *   npm run build:team -- [--report-to http://192.168.1.10:4179 | --report-to "G:\Shared drives\QA\team-inbox"] [--out dist/team-edition] [--zip]
 *   (without --report-to: the admin's receiver address + token from Settings -> Team sync are used)
 *
 * Safety: personal files are never copied (logins, sessions, runs, bugs, QA data, .env ...), the admin's fallback login /
 * test email in utils/ are blanked, and the finished copy is scanned - the build FAILS if any admin login, password,
 * token or key is found in it.
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? (process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : true) : undefined; };
const OUT = path.resolve(ROOT, String(arg('out') || 'dist/team-edition'));
// the build DELETES its output folder first: it must be a folder inside dist/ (never the repo, a parent or anything else)
{ const DIST = path.join(ROOT, 'dist'); const rel = path.relative(DIST, OUT);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel) || fs.existsSync(path.join(OUT, '.git'))) { console.error(`build-team: --out must be a folder inside dist/ (got ${OUT}) - nothing was built or deleted (a git clone such as dist/team-repo is refused too).`); process.exit(1); } }
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };

// ---------- what never goes to the team ----------
const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', 'agent', 'agent-reports', 'qa-data', 'qa-demo', 'generated', '.github', '.claude', 'state', 'test-results', 'playwright-report', 'blob-report', 'scripts']);
const SKIP_PATHS = [
  'dashboard/local', 'dashboard/helpers.js', 'dashboard/helpers-server.js', 'dashboard/assistant.js', 'dashboard/qa.js', 'dashboard/qa-support.js', 'dashboard/qa-server.js', 'dashboard/.auth', 'dashboard/runs', 'dashboard/bugs', 'dashboard/team',
  'dashboard/team-data', 'dashboard/team-sync.json', 'dashboard/subscriptions.json', 'WhiteLabel_Audit', 'dashboard/outbox', 'dashboard/wallpapers', 'tests/saved', 'tests/imported', 'CLAUDE.md', 'COMMANDS.md',
  'my-details.json', 'affiliate-accounts.json', 'product-setup.json', 'whitelabel-account.json', 'mcp-accounts.json', 'notify-email.json', 'edition.json', 'created_accounts.csv', '.env',
];
const skip = (rel) => { const r = rel.replace(/\\/g, '/'); return SKIP_DIRS.has(r.split('/')[0]) || SKIP_PATHS.some((s) => r === s || r.startsWith(`${s}/`)) || /\.(log|tmp)$/.test(r); };
function copyTree(src, rel = '') {
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const r = rel ? `${rel}/${e.name}` : e.name; if (skip(r)) continue;
    const from = path.join(src, e.name), to = path.join(OUT, r);
    if (e.isDirectory()) { fs.mkdirSync(to, { recursive: true }); copyTree(from, r); }
    else if (e.isFile()) { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(from, to); }
  }
}
const edit = (rel, fn) => { const f = path.join(OUT, rel); if (!fs.existsSync(f)) return; fs.writeFileSync(f, fn(fs.readFileSync(f, 'utf8'))); };

// ---------- build ----------
if (fs.existsSync(OUT)) fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
copyTree(ROOT);
for (const d of ['dashboard/runs', 'dashboard/bugs/img']) fs.mkdirSync(path.join(OUT, d), { recursive: true });
fs.writeFileSync(path.join(OUT, 'dashboard', 'bugs', 'bugs.json'), '[]\n');
fs.writeFileSync(path.join(OUT, 'dashboard', 'runs', 'README.txt'), 'Run history of this laptop (each run is also sent to the admin dashboard).\n');

// the admin's fallback login / details are blanked (each team member sets their own in Settings -> My details)
edit('utils/affiliate-config.ts', (s) => s.replace(/const DEFAULT_VENDOR: AffAccount = \{[^}]*\};/, "const DEFAULT_VENDOR: AffAccount = { name: 'Vendor', email: '', password: '' };"));
// a clone of the team repo has no edition.json (git-ignored: it holds the receiver token) - the copy is ALWAYS the team edition
edit('dashboard/edition.js', (s) => {
  const o = s.replace("const EDITION = cfg.edition === 'team' ? 'team' : 'admin';", "const EDITION = 'team'; // team build: always the team edition (edition.json only holds member / receiver settings)");
  if (o === s) throw new Error('build-team: could not pin the team edition in dashboard/edition.js');
  return o;
});
edit('utils/my-details.ts', (s) => s.replace(/testEmail:\s*'[^']*'/, "testEmail: ''").replace(/firstName:\s*'[^']*'/, "firstName: ''").replace(/phone:\s*'[^']*'/, "phone: ''"));
// credentials file (git-ignored in the repo): from the member's own login, never the admin's
fs.mkdirSync(path.join(OUT, 'config'), { recursive: true });
fs.writeFileSync(path.join(OUT, 'config', 'test-credentials.ts'), `import { loginAccount } from '../utils/account-profile';
import { ME } from '../utils/my-details';
// this laptop's login (Settings -> My details / Test account) - see utils/account-profile.ts
const LOGIN = loginAccount();
export const TEST_CREDENTIALS = {
  email: LOGIN.email,
  password: LOGIN.password,
  testCustomerEmail: process.env.TEST_CUSTOMER_EMAIL || ME.testEmail,
  stripe: { cardNumber: process.env.STRIPE_TEST_CARD || '4242424242424242', expiry: process.env.STRIPE_TEST_EXPIRY || '12 / 34', cvc: process.env.STRIPE_TEST_CVC || '123' },
};
`);
// package.json: no admin scripts / admin-only dependencies
edit('package.json', (s) => {
  const p = JSON.parse(s); p.name = `${p.name || 'flexifunnels-qa'}-team`;
  p.scripts = Object.fromEntries(Object.entries(p.scripts || {}).filter(([k]) => !/^(agent|qa|saved|gen|build|custom|wl):/.test(k) && k !== 'build:team'));
  for (const d of ['@anthropic-ai/sdk', 'exceljs', 'mammoth', 'pdfjs-dist']) delete (p.dependencies || {})[d];
  return `${JSON.stringify(p, null, 2)}\n`;
});
edit('package-lock.json', () => ''); fs.rmSync(path.join(OUT, 'package-lock.json'), { force: true }); // regenerated by npm install on the laptop
// the page: no assistant / QA Lab menu entries or scripts (the server also refuses them)
edit('dashboard/index.html', (s) => s.replace(/<button class="navitem" data-view="assistant"[\s\S]*?<\/button>/, '').replace(/<button class="navitem" data-view="qa"[\s\S]*?<\/button>/, '')
  .replace(/<script src="(assistant|qa|qa-support|helpers)\.js"><\/script>\n?/g, '').replace(/<section class="view" id="(assistantView|qaView)"[^>]*><\/section>\n?/g, ''));
// flows.json: no white-label module
edit('dashboard/flows.json', (s) => { const f = JSON.parse(s); if (f.whitelabel) f.whitelabel.flows = []; return `${JSON.stringify(f, null, 1)}\n`; });

// edition.json: team + where results go
const ts = readJson(path.join(ROOT, 'dashboard', 'team-sync.json'), {});
const lan = Object.values(os.networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal);
const reportTo = typeof arg('report-to') === 'string' ? arg('report-to') : (ts.enabled && lan ? `http://${lan.address}:${ts.port || 4179}` : '');
fs.writeFileSync(path.join(OUT, 'edition.json'), `${JSON.stringify({ edition: 'team', member: '', reportTo, token: ts.token || '' }, null, 2)}\n`);
fs.writeFileSync(path.join(OUT, 'TEAM-README.md'), `# FlexiFunnels QA - team edition

1. Install Node.js 26+, then in this folder: \`npm install\` and \`npx playwright install chromium\`.
2. \`npm run dashboard\` and open http://localhost:4178.
3. Settings -> **My details**: your FlexiFunnels login, test email, name. Settings -> **Team**: your name as the admin should see it,
   then "Test connection".
4. Run Main suite flows from the dashboard, report bugs in the Bug sheet. Every finished run and every bug is sent to the admin's
   dashboard automatically (kept and re-sent later when the admin cannot be reached).

Results go to: ${reportTo || '(not set - ask the admin for the receiver address)'}
`);

// ---------- safety scan: no admin secrets / personal data in the copy ----------
const secrets = [];
const myd = readJson(path.join(ROOT, 'my-details.json'), {}); const aff = readJson(path.join(ROOT, 'affiliate-accounts.json'), {}); const mcp = readJson(path.join(ROOT, 'mcp-accounts.json'), {}); const wl = readJson(path.join(ROOT, 'whitelabel-account.json'), {});
const ne = readJson(path.join(ROOT, 'notify-email.json'), {}); // run-email account + app password
const envTxt = (() => { try { return fs.readFileSync(path.join(ROOT, '.env'), 'utf8'); } catch { return ''; } })();
for (const v of [ne.user, ne.pass, myd.loginEmail, myd.loginPassword, myd.testEmail, wl.email, wl.password, ...[aff.vendor, ...(aff.affiliates || [])].flatMap((x) => (x && typeof x === 'object' ? [x.email, x.password] : [])), ...((mcp.accounts || []).flatMap((a) => [a.email, a.password])),
  ...[...envTxt.matchAll(/^[A-Z_]*(KEY|TOKEN|SECRET|PASSWORD)[A-Z_]*=(.+)$/gm)].map((m) => m[2].trim())]) if (v && String(v).length >= 6 && !/^\d{1,7}$/.test(String(v))) secrets.push(String(v)); // short all-digit values (e.g. 123456) are everyday test data in the code (OTPs, phones) - the admin chose to allow them
const found = [];
(function scan(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name); if (e.isDirectory()) { scan(f); continue; }
    if (fs.statSync(f).size > 5e6 || !/\.(ts|js|mjs|mts|json|md|txt|html|css|csv|yml|env)$/i.test(e.name)) continue;
    if (e.name === 'edition.json') continue; // holds the receiver token on purpose
    const t = fs.readFileSync(f, 'utf8'); for (const s of secrets) if (t.includes(s)) found.push(`${path.relative(OUT, f)} contains a secret (${s.slice(0, 3)}…)`);
  }
})(OUT);
if (found.length) { fs.rmSync(OUT, { recursive: true, force: true }); console.error(`BUILD STOPPED - admin data found in the team copy:\n${found.join('\n')}`); process.exit(1); }

let zipped = '';
if (arg('zip')) { zipped = `${OUT}.zip`; fs.rmSync(zipped, { force: true }); try { execFileSync('powershell', ['-NoProfile', '-Command', `Compress-Archive -Path '${OUT}\\*' -DestinationPath '${zipped}'`], { stdio: 'ignore' }); } catch { zipped = '(zip failed - share the folder)'; } }
const count = (d) => fs.readdirSync(d, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? count(path.join(d, e.name)) : 1), 0);
console.log(`Team edition built: ${path.relative(ROOT, OUT)} (${count(OUT)} files)${zipped ? ` + ${zipped}` : ''}
  results go to: ${reportTo || '(not set - pass --report-to, or turn on Settings -> Team sync first)'}
  safety scan: no admin login, password, token or key found`);
