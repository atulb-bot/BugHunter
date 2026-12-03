/*
 * EDITIONS - admin (the owner: everything) and team (the team's copy: manual testing + Main suite flows only).
 *
 * The admin edition is this repository as it is (no edition.json, or "edition": "admin").
 * The team edition is a separate folder made by `npm run build:team` (scripts/build-team.mjs): it does NOT contain the
 * AI assistant, the QA Lab, the MCP / agent code, custom scripts or the white-label module, and its edition.json says
 * "team". So the advanced features are not just hidden - the code is not there. This file is the second line: the team
 * server refuses those routes and runs only Main suite flows on the user / test profiles.
 *
 * edition.json (written by build:team, git-ignored):
 *   { "edition": "team", "member": "", "reportTo": "<admin receiver URL or a shared folder path>", "token": "<shared secret>" }
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const FILE = path.join(ROOT, 'edition.json');
function read() { try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { return {}; } }
const cfg = read();
const EDITION = cfg.edition === 'team' ? 'team' : 'admin';
const isTeam = EDITION === 'team';

/** Main suite = every listed flow except the white-label module, saved / generated tests and imported custom scripts. */
const NOT_MAIN = /^(wl|saved|gen|custom|agent|qa|dashboard):/;
function isMainSuite(script, flowsJson) {
  if (!script || NOT_MAIN.test(script) || script === '__setup') return false;
  const wlOnly = new Set(((flowsJson && flowsJson.whitelabel && flowsJson.whitelabel.flows) || []).filter((n) => /^wl:/.test(n)));
  return !wlOnly.has(script);
}
/** Routes the team edition never serves (the code for most of them is not even in the team folder). */
const TEAM_BLOCKED = [/^\/api\/agent\//, /^\/api\/qa\//, /^\/api\/import/, /^\/api\/imported/, /^\/api\/custom/, /^\/api\/schedules/, /^\/api\/team(\/|$)/, /^\/api\/whitelabel/, /^\/api\/trace/, /^\/api\/team-live/,
  /^\/api\/wl-audit/, /^\/api\/subs(\/|$)/, /^\/api\/generate-script/]; // white-label audit, subscriptions, custom-script generator: admin only (their data / tests/imported are not in the team build)

function teamConfig() { return read(); }
function saveTeamConfig(patch) { const cur = read(); const next = { ...cur, ...patch, edition: cur.edition || EDITION }; fs.writeFileSync(FILE, JSON.stringify(next, null, 2)); return next; }

module.exports = { EDITION, isTeam, isMainSuite, TEAM_BLOCKED, teamConfig, saveTeamConfig };
