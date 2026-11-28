/**
 * MCP OAUTH for the FlexiFunnels connectors (FlexiAgent, FlexiMembership, FlexiViral, FlexiProof bridge).
 * They follow the MCP authorization spec: 401 + resource metadata -> authorization server metadata -> dynamic client
 * registration (public client) -> authorization code + PKCE (S256) -> tokens (+ refresh). The sign-in page is driven by
 * a headless browser with the account from mcp-accounts.json (git-ignored). Tokens are kept per connector + account in
 * dashboard/.auth/mcp-<connector>-<account>.json (git-ignored) and refreshed when they expire.
 * The password is never printed, logged or sent to a model.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { chromium } from '@playwright/test';
import { ROOT, REPORTS_DIR } from '../lib/env.mts';
import { loginFor } from '../lib/applogin.mts';

/** profile: use that dashboard profile's own login (Test account = affiliate-accounts.json vendor) - not copied into this file. */
export interface Account { id: string; label: string; tier?: number; email: string; password: string; profile?: 'test' | 'user' }
/** accounts: only these account ids are used with this connector (empty = every account). */
export interface Connector { id: string; label: string; url: string; accounts?: string[] }
interface Saved { clientId: string; redirectUri: string; tokenEndpoint: string; accessToken: string; refreshToken?: string; expiresAt: number; scope?: string; at: number }

const CFG = path.join(ROOT, 'mcp-accounts.json');
export function mcpConfig(): { accounts: Account[]; connectors: Connector[] } {
  try {
    const j = JSON.parse(fs.readFileSync(CFG, 'utf8'));
    const accounts = (j.accounts || []).map((a: Account) => { if (!a.profile) return a; const l = loginFor(a.profile); return { ...a, email: l?.email || '', password: l?.password || '' }; });
    return { accounts, connectors: j.connectors || [] };
  } catch { return { accounts: [], connectors: [] }; }
}
export function saveMcpConfig(c: { accounts: Account[]; connectors: Connector[] }) {
  let j: Record<string, unknown> = {}; try { j = JSON.parse(fs.readFileSync(CFG, 'utf8')); } catch { /* new file */ }
  // a profile account keeps no login of its own here (it is read from the profile each time)
  const accounts = c.accounts.map((a) => (a.profile ? { id: a.id, label: a.label, tier: a.tier, profile: a.profile, email: '', password: '' } : a));
  fs.writeFileSync(CFG, JSON.stringify({ ...j, accounts, connectors: c.connectors }, null, 2));
}
const tokenFile = (conn: string, acc: string) => path.join(ROOT, 'dashboard', '.auth', `mcp-${conn.replace(/[^\w-]/g, '')}-${acc.replace(/[^\w-]/g, '')}.json`);
const REDIRECT = 'http://127.0.0.1:53682/oauth/callback';
const b64url = (b: Buffer) => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function getJson(url: string): Promise<Record<string, unknown>> {
  const r = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r.json() as Promise<Record<string, unknown>>;
}
/** resource metadata (from the 401 header, else the well-known path) -> authorization server metadata */
export async function discover(url: string): Promise<{ resource: string; as: Record<string, string | string[]>; status: number; ms: number }> {
  const t0 = Date.now();
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'bughunter-probe', version: '1' } } }), signal: AbortSignal.timeout(20000) });
  const ms = Date.now() - t0;
  const hdr = r.headers.get('www-authenticate') || '';
  const u = new URL(url);
  const metaUrl = /resource_metadata="([^"]+)"/.exec(hdr)?.[1] || `${u.origin}/.well-known/oauth-protected-resource${u.pathname}`;
  const rm = await getJson(metaUrl);
  const asUrl = String((rm.authorization_servers as string[] | undefined)?.[0] || u.origin);
  const a = new URL(asUrl);
  const as = await getJson(`${a.origin}/.well-known/oauth-authorization-server${a.pathname === '/' ? '' : a.pathname}`).catch(() => getJson(`${a.origin}/.well-known/openid-configuration`));
  return { resource: String(rm.resource || url), as: as as Record<string, string | string[]>, status: r.status, ms };
}

async function tokenRequest(endpoint: string, form: Record<string, string>): Promise<{ access_token: string; refresh_token?: string; expires_in?: number; scope?: string }> {
  const r = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: new URLSearchParams(form).toString(), signal: AbortSignal.timeout(30000) });
  const j = await r.json().catch(() => ({})) as Record<string, unknown>;
  if (!r.ok || !j.access_token) throw new Error(`token endpoint: HTTP ${r.status} ${String(j.error_description || j.error || j.message || '').slice(0, 200)}`);
  return j as { access_token: string; refresh_token?: string; expires_in?: number; scope?: string };
}

/** Full sign-in: register, drive the sign-in + consent page in a headless browser, exchange the code. */
export async function signIn(conn: Connector, acc: Account, log: (s: string) => void = () => {}): Promise<Saved> {
  const d = await discover(conn.url);
  const as = d.as as Record<string, string>;
  log(`sign-in server ${as.issuer}`);
  const reg = await fetch(as.registration_endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, signal: AbortSignal.timeout(20000),
    body: JSON.stringify({ client_name: 'Flexi BugHunter (QA)', redirect_uris: [REDIRECT], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none', scope: 'mcp:use' }) });
  const client = await reg.json().catch(() => ({})) as { client_id?: string; error?: string; message?: string };
  if (!reg.ok || !client.client_id) throw new Error(`client registration: HTTP ${reg.status} ${client.error || client.message || ''}`);
  const verifier = b64url(crypto.randomBytes(32)), challenge = b64url(crypto.createHash('sha256').update(verifier).digest()), state = b64url(crypto.randomBytes(12));
  const authUrl = `${as.authorization_endpoint}?${new URLSearchParams({ response_type: 'code', client_id: client.client_id, redirect_uri: REDIRECT, code_challenge: challenge, code_challenge_method: 'S256', state, scope: 'mcp:use', resource: d.resource })}`;
  const browser = await chromium.launch();
  let code = '', shot = '', refused = '';
  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } }); const page = await ctx.newPage();
    if (process.env.MCP_OAUTH_DEBUG) { const hide = (u: string) => u.replace(/(code|state|code_challenge|token)=[^&]+/g, '$1=…'); page.on('framenavigated', (fr) => { if (fr === page.mainFrame()) log('nav ' + hide(fr.url()).slice(0, 160)); }); page.on('request', (rq) => { if (rq.isNavigationRequest()) log('req ' + rq.method() + ' ' + hide(rq.url()).slice(0, 160)); }); page.on('response', (rs) => { if (rs.request().isNavigationRequest()) log('res ' + rs.status() + ' ' + hide(rs.headers()['location'] || '').slice(0, 160)); if (rs.request().isNavigationRequest() && rs.status() >= 400) rs.text().then((t) => log(`page ${rs.status()}: ${t.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300)}`)).catch(() => {}); }); }
    // the redirect back to us carries the code: catch it without running a local server
    // (a navigation that arrives through a 302 is not routed by Playwright, so the request itself is read; nothing listens
    //  on the callback port - the browser shows an error page there, which does not matter)
    page.on('request', (rq) => { if (!rq.url().startsWith(REDIRECT)) return; const u = new URL(rq.url()); if (u.searchParams.get('state') === state) code = u.searchParams.get('code') || code; });
    // the code can arrive in any tab (SSO may open a new one)
    ctx.on('page', (p2) => p2.on('request', (rq) => { if (!rq.url().startsWith(REDIRECT)) return; const u = new URL(rq.url()); if (u.searchParams.get('state') === state) code = u.searchParams.get('code') || code; }));
    const authHost = new URL(as.authorization_endpoint).host;
    const fillLogin = async (pg: import('@playwright/test').Page): Promise<boolean> => {
      const email = pg.getByRole('textbox', { name: /email/i }).or(pg.locator('input[type="email"], input[name="email"]')).first();
      if (!(await email.waitFor({ state: 'visible', timeout: 2500 }).then(() => true).catch(() => false))) return false;
      await email.fill(acc.email); const pw = pg.locator('input[type="password"]').first(); await pw.fill(acc.password, { timeout: 8000 });
      await pg.getByRole('button', { name: /log ?in|sign ?in|continue|submit/i }).first().click({ timeout: 8000 }).catch(() => pw.press('Enter'));
      await pg.waitForLoadState('domcontentloaded', { timeout: 20000 }).catch(() => {}); await pg.waitForTimeout(2500); return true;
    };
    // 1. connectors on other FlexiFunnels apps sign in through FlexiFunnels (SSO): log in there first
    if (authHost !== 'app.flexifunnels.com') {
      await page.goto('https://app.flexifunnels.com/login', { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
      if (await fillLogin(page)) log('signed in to FlexiFunnels (for single sign-on)');
    }
    await page.goto(authUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
    const end = Date.now() + 120000; let consented = 0, hops = 0, appsTried = false, ssoTries = 0;
    const SSO = /sign ?in with flexi ?funnels|log ?in to flexi ?funnels|continue with flexi ?funnels|login with flexi ?funnels/i;
    while (!code && Date.now() < end) {
      // the tab on the authorize page if there is one (an app launched from the Apps list opens its own tab), else the newest
      const pages = ctx.pages(); const pg = pages.find((x) => x.url().startsWith(as.authorization_endpoint)) || pages[pages.length - 1] || page;
      if (await fillLogin(pg)) { log('signed in'); continue; }
      if (pg.url().startsWith(as.authorization_endpoint)) {
        // the server refused this account (e.g. "This account can't connect") - stop and report its own words
        const txt = (await pg.locator('body').innerText({ timeout: 3000 }).catch(() => '')).replace(/\s+/g, ' ');
        if (/can.?t connect|cannot connect|not available|not allowed|forbidden|access denied|upgrade your plan/i.test(txt) && !/\b(allow|authori[sz]e)\b/i.test(txt.slice(0, 400))) { refused = txt.replace(/signed in as \S+/i, 'signed in as [account]').slice(0, 300); break; }
      }
      const allow = pg.getByRole('button', { name: /^(allow|authori[sz]e|approve|accept|grant|yes)/i }).first();
      if (await allow.waitFor({ state: 'visible', timeout: 2000 }).then(() => true).catch(() => false)) { await allow.click({ timeout: 8000 }).catch(() => {}); consented++; log('access approved'); await pg.waitForTimeout(2500); if (consented > 3) break; continue; }
      const sso = pg.getByRole('button', { name: SSO }).or(pg.getByRole('link', { name: SSO })).first();
      if (ssoTries < 1 && await sso.waitFor({ state: 'visible', timeout: 1500 }).then(() => true).catch(() => false)) {
        ssoTries++; await sso.click({ timeout: 8000 }).catch(() => {}); log('single sign-on with FlexiFunnels'); await pg.waitForTimeout(5000); hops++;
        await page.goto(authUrl, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {}); continue;
      }
      // FlexiMembership-style: "open the app from the FlexiFunnels Apps list" - launch it there, then come back
      if (!appsTried && (ssoTries >= 1 || /instructions to login|click on the .*app from the list/i.test(await pg.locator('body').innerText({ timeout: 3000 }).catch(() => '')))) {
        appsTried = true; const appName = conn.label.replace(/\s*\(.*\)$/, '');
        await page.goto('https://app.flexifunnels.com/apps', { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {}); await page.waitForTimeout(3000);
        // "FlexiMembership" must also match the tile heading "Flexi Membership"
        const nameRe = new RegExp(`^\\s*${appName.replace(/[^A-Za-z0-9 ]/g, '').replace(/([a-z])([A-Z])/g, '$1\\s*$2').replace(/ /g, '\\s*')}\\s*$`, 'i');
        const heading = page.getByRole('heading', { name: nameRe }).first();
        const seen = await heading.waitFor({ state: 'visible', timeout: 20000 }).then(() => true).catch(() => false);
        log(`Apps page ${page.url().replace(/\?.*/, '')}: "${appName}" tile ${seen ? 'found' : `NOT found (looked for ${nameRe})`}`);
        // the nearest box around the heading that holds its Launch / Open control (the text may carry a non-breaking space)
        const card = heading.locator('xpath=ancestor::*[.//*[self::button or self::a][contains(., "Launch") or contains(., "Open")]][1]');
        const launch = card.getByRole('button', { name: /launch|open/i }).or(card.getByRole('link', { name: /launch|open/i })).first();
        // a cookie banner / replay bar can cover the tile: accept the banner, scroll the button in, force the click if still covered
        await page.getByRole('button', { name: /^accept all$/i }).first().click({ timeout: 3000 }).catch(() => {});
        // dialogs that cover the Apps page on some accounts (e.g. "Your Onboarding Progress"): Escape, then their close button
        for (let k = 0; k < 3; k++) {
          await page.keyboard.press('Escape').catch(() => {}); await page.waitForTimeout(400);
          const close = page.locator('[role="dialog"] button, .modal button, [class*="modal" i] button, [class*="popup" i] button').filter({ hasText: /^\s*(×|✕|x|close)?\s*$/i }).filter({ visible: true }).first()
            .or(page.locator('button[aria-label*="close" i], [class*="close" i][role="button"], button[class*="close" i]').filter({ visible: true }).first());
          if (!(await close.count().catch(() => 0))) break;
          await close.first().click({ timeout: 3000 }).catch(() => {}); await page.waitForTimeout(600);
        }
        await launch.scrollIntoViewIfNeeded({ timeout: 5000 }).catch(() => {});
        // last resort: run the button's own click handler (a covering layer would swallow a real click)
        launch.click = ((orig) => (o?: Parameters<typeof orig>[0]) => orig.call(launch, o).catch(() => launch.dispatchEvent('click')))(launch.click);
        const [popup] = await Promise.all([ctx.waitForEvent('page', { timeout: 20000 }).catch(() => null), launch.click({ timeout: 10000 }).catch((e: Error) => log(`Launch not found for ${appName}: ${e.message.split('\n')[0]}`))]);
        // the app opens in a new tab and signs in there (FlexiFunnels hands over the session): wait until it has landed
        if (popup) { await popup.waitForLoadState('domcontentloaded', { timeout: 30000 }).catch(() => {}); await popup.waitForURL((u: URL) => !/\/login\b/.test(u.pathname), { timeout: 30000 }).catch(() => {}); }
        await page.waitForTimeout(3000);
        log(`launched ${appName} from the FlexiFunnels Apps list${popup ? ` -> ${new URL(popup.url()).host}${new URL(popup.url()).pathname}` : ' (no new tab opened)'}`);
        await page.bringToFront(); await page.goto(authUrl, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {}); hops++; continue;
      }
      // landed somewhere else (e.g. the app's dashboard after SSO): go back to the authorize address
      const onAuthorize = pg.url().startsWith(as.authorization_endpoint);
      if (!onAuthorize && hops < 5) { hops++; log('back to the authorize page'); await page.bringToFront(); await page.goto(authUrl, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {}); continue; }
      await pg.waitForTimeout(1500);
      if (hops >= 5 && !onAuthorize) break;
    }
    if (!code) { fs.mkdirSync(path.join(REPORTS_DIR, 'mcp'), { recursive: true }); shot = path.join(REPORTS_DIR, 'mcp', `signin-${conn.id}.png`); await page.screenshot({ path: shot }).catch(() => {}); }
  } finally { await browser.close(); }
  if (!code && refused) throw new Error(`the connector refused this account: "${refused}"`);
  if (!code) throw new Error(`no authorization code came back (sign-in or consent did not finish)${shot ? ` - screenshot ${path.relative(ROOT, shot)}` : ''}`);
  const t = await tokenRequest(as.token_endpoint, { grant_type: 'authorization_code', code, redirect_uri: REDIRECT, client_id: client.client_id, code_verifier: verifier, resource: d.resource });
  const saved: Saved = { clientId: client.client_id, redirectUri: REDIRECT, tokenEndpoint: as.token_endpoint, accessToken: t.access_token, refreshToken: t.refresh_token, expiresAt: Date.now() + (t.expires_in || 3600) * 1000, scope: t.scope, at: Date.now() };
  fs.mkdirSync(path.dirname(tokenFile(conn.id, acc.id)), { recursive: true }); fs.writeFileSync(tokenFile(conn.id, acc.id), JSON.stringify(saved, null, 1));
  return saved;
}

/** A valid access token: saved -> refreshed -> full sign-in. */
export async function accessToken(conn: Connector, acc: Account, log: (s: string) => void = () => {}, force = false): Promise<{ token: string; how: 'saved' | 'refreshed' | 'signed in' }> {
  const f = tokenFile(conn.id, acc.id);
  let saved: Saved | null = null; try { saved = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { /* none yet */ }
  if (saved && !force && saved.expiresAt > Date.now() + 60000) return { token: saved.accessToken, how: 'saved' };
  if (saved?.refreshToken && !force) {
    try {
      const t = await tokenRequest(saved.tokenEndpoint, { grant_type: 'refresh_token', refresh_token: saved.refreshToken, client_id: saved.clientId, resource: conn.url });
      Object.assign(saved, { accessToken: t.access_token, refreshToken: t.refresh_token || saved.refreshToken, expiresAt: Date.now() + (t.expires_in || 3600) * 1000, at: Date.now() });
      fs.writeFileSync(f, JSON.stringify(saved, null, 1)); return { token: saved.accessToken, how: 'refreshed' };
    } catch (e) { log(`refresh failed (${(e as Error).message}) - signing in again`); }
  }
  const s = await signIn(conn, acc, log);
  return { token: s.accessToken, how: 'signed in' };
}
export function forgetToken(conn: string, acc: string) { fs.rmSync(tokenFile(conn, acc), { force: true }); }
