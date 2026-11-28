/**
 * PUBLISH THE TEAM EDITION to the team's GitHub repo:
 *   npm run team:publish [-- --report-to http://192.168.1.10:4179] [--repo https://user@github.com/org/repo.git]
 * 1. builds it (scripts/build-team.mjs - stops if any admin login / secret is found in the copy),
 * 2. keeps a clone of the team repo in dist/team-repo, replaces its files with the new build,
 * 3. commits "Team edition <date>" and pushes to main (nothing to push = nothing changed).
 * The admin code and history never go there: only the built copy. dist/ is git-ignored here.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const arg = (n) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : undefined; };
const REPO = arg('repo') || process.env.TEAM_REPO || 'https://atulb-bot@github.com/atulb-bot/TEST-DASHBOARD.git';
const BUILD = path.join(ROOT, 'dist', 'team-edition');
const CLONE = path.join(ROOT, 'dist', 'team-repo');
const run = (cmd, args, cwd = ROOT, quiet = false) => {
  const r = spawnSync(cmd, args, { cwd, stdio: quiet ? 'pipe' : 'inherit', encoding: 'utf8', shell: false });
  return { ok: r.status === 0, out: `${r.stdout || ''}${r.stderr || ''}` };
};

// 1. build (the secret scan is part of it)
const buildArgs = argv.filter((a, i) => !(a === '--repo' || argv[i - 1] === '--repo'));
if (!run(process.execPath, [path.join(ROOT, 'scripts', 'build-team.mjs'), ...buildArgs]).ok) { console.error('\nTeam build failed - nothing published.'); process.exit(1); }

// 2. the team repo's clone
if (!fs.existsSync(path.join(CLONE, '.git'))) {
  fs.rmSync(CLONE, { recursive: true, force: true });
  const c = run('git', ['clone', REPO, CLONE]);
  if (!c.ok) { console.error(`\nCould not clone ${REPO}.\nCreate the repo on GitHub first (it may be empty) and sign in to Git with the account that owns it.`); process.exit(1); }
}
for (const e of fs.readdirSync(CLONE)) if (e !== '.git') fs.rmSync(path.join(CLONE, e), { recursive: true, force: true });
fs.cpSync(BUILD, CLONE, { recursive: true });

// 3. commit + push
run('git', ['add', '-A'], CLONE);
if (run('git', ['diff', '--cached', '--quiet'], CLONE, true).ok) { console.log('\nTeam edition unchanged - nothing to push.'); process.exit(0); }
const msg = `Team edition ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`;
run('git', ['commit', '-q', '-m', msg], CLONE);
run('git', ['branch', '-M', 'main'], CLONE);
const p = run('git', ['push', '-u', 'origin', 'main'], CLONE);
if (!p.ok) { console.error('\nPush failed: sign in to Git as the owner of the team repo, then run npm run team:publish again.'); process.exit(1); }
console.log(`\n✅ ${msg} pushed to ${REPO.replace(/\/\/[^@/]+@/, '//')}`);
