/* ============================================================ WHITE LABEL AUDIT RESULTS (Results -> White label audit)
   Read-only view of WhiteLabel_Audit/ (written by tests/whitelabel-audit.spec.ts, npm run wl:audit):
   GET /api/wl-audit            -> summary, readiness, progress, bugs (with their report text), counts
   GET /api/wl-audit/file?p=... -> one evidence file (png / md / csv) from inside WhiteLabel_Audit only */
const fs = require('fs');
const path = require('path');

const DIR = path.resolve(__dirname, '..', 'WhiteLabel_Audit');
const read = (rel) => { try { return fs.readFileSync(path.join(DIR, rel), 'utf8'); } catch { return ''; } };
const TYPES = { '.png': 'image/png', '.md': 'text/markdown; charset=utf-8', '.csv': 'text/csv; charset=utf-8', '.json': 'application/json', '.webm': 'video/webm' };

function handle(req, res, p, url, send) {
  if (p === '/api/wl-audit' && req.method === 'GET') {
    if (!fs.existsSync(DIR)) { send(res, 200, { exists: false }); return true; }
    let bugs = []; try { bugs = JSON.parse(read('Logs/bugs.json') || '[]'); } catch { bugs = []; }
    const files = fs.existsSync(path.join(DIR, 'Bug_Reports')) ? fs.readdirSync(path.join(DIR, 'Bug_Reports')) : [];
    for (const b of bugs) {
      const f = files.find((x) => x.startsWith(b.id + '_'));
      b.report = f ? read(`Bug_Reports/${f}`) : '';
      // evidence paths inside the report (Screenshots/...png)
      b.shots = [...new Set((b.report.match(/Screenshots[\\/][^\s·]+?\.png/g) || []).map((s) => s.replace(/\\/g, '/')))];
    }
    let pages = []; try { pages = JSON.parse(read('Logs/pages.json') || '[]'); } catch { pages = []; }
    const stat = fs.existsSync(path.join(DIR, 'Logs', 'pages.json')) ? fs.statSync(path.join(DIR, 'Logs', 'pages.json')).mtime : null;
    send(res, 200, {
      exists: true, updated: stat, summary: read('Summary/A_Executive_Summary.md'), readiness: read('Summary/I_Production_Readiness.md'),
      apps: read('Summary/D_Application_Report.md'), domains: read('Summary/F_Domain_URL_Report.md'), emails: read('Summary/E_Email_Branding_Report.md'),
      banners: read('Summary/C_Banner_Popup_Report.md'), progress: read('Summary/PROGRESS.md'), bugs,
      counts: { screens: pages.filter((x) => x.status !== 'BLOCKED').length, pass: pages.filter((x) => x.status === 'PASS').length, fail: pages.filter((x) => x.status === 'FAIL').length, blocked: pages.filter((x) => x.status === 'BLOCKED').length },
    });
    return true;
  }
  if (p === '/api/wl-audit/file' && req.method === 'GET') {
    const rel = String(url.searchParams.get('p') || '').replace(/\\/g, '/');
    const full = path.resolve(DIR, rel);
    if (!rel || !full.startsWith(DIR + path.sep) || !TYPES[path.extname(full).toLowerCase()] || !fs.existsSync(full)) { send(res, 404, { error: 'not found' }); return true; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(full).toLowerCase()], 'Cache-Control': 'no-store' });
    fs.createReadStream(full).pipe(res);
    return true;
  }
  return false;
}

module.exports = { handle };
