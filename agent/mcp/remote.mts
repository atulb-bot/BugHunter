/**
 * MCP client for a REMOTE connector with OAuth (oauth.mts): Streamable HTTP, JSON-RPC 2.0, session id, SSE or JSON
 * replies, one automatic re-sign-in on 401. Records every call (method, ms, ok / error) for the connection report.
 */
import { accessToken, type Account, type Connector } from './oauth.mts';

export interface Tool { name: string; title?: string; description?: string; inputSchema?: { type?: string; properties?: Record<string, { type?: string; description?: string; enum?: unknown[] }>; required?: string[] }; annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean; title?: string } }
export interface CallRecord { method: string; tool?: string; ms: number; ok: boolean; error?: string; at: number }

export class RemoteMcp {
  conn: Connector; acc: Account; log: (s: string) => void;
  sessionId = ''; nextId = 1; token = ''; server: { name?: string; version?: string; protocolVersion?: string; instructions?: string; capabilities?: Record<string, unknown> } = {};
  calls: CallRecord[] = []; authHow = '';
  constructor(conn: Connector, acc: Account, log: (s: string) => void = () => {}) { this.conn = conn; this.acc = acc; this.log = log; }

  private async post(body: unknown, retried = false): Promise<Response> {
    if (!this.token) { const t = await accessToken(this.conn, this.acc, this.log); this.token = t.token; this.authHow = t.how; }
    const res = await fetch(this.conn.url, { method: 'POST', signal: AbortSignal.timeout(90000),
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${this.token}`, 'MCP-Protocol-Version': this.server.protocolVersion || '2025-06-18', ...(this.sessionId ? { 'Mcp-Session-Id': this.sessionId } : {}) },
      body: JSON.stringify(body) });
    if (res.status === 401 && !retried) { const t = await accessToken(this.conn, this.acc, this.log, true); this.token = t.token; this.authHow = 'signed in again'; return this.post(body, true); }
    return res;
  }
  async rpc(method: string, params?: unknown, tool?: string): Promise<unknown> {
    const t0 = Date.now(); const id = this.nextId++;
    try {
      const res = await this.post({ jsonrpc: '2.0', id, method, params });
      const sid = res.headers.get('mcp-session-id'); if (sid) this.sessionId = sid;
      if (!res.ok) throw new Error(`HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
      const type = res.headers.get('content-type') || ''; let msg: { result?: unknown; error?: { code?: number; message: string } } | null = null;
      if (type.includes('text/event-stream')) {
        for (const block of (await res.text()).split(/\r?\n\r?\n/)) {
          const data = block.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('');
          if (!data) continue; try { const m = JSON.parse(data); if (m.id === id && ('result' in m || 'error' in m)) { msg = m; break; } } catch { /* next */ }
        }
      } else msg = await res.json();
      if (!msg) throw new Error('no answer');
      if (msg.error) throw new Error(`${msg.error.code ?? ''} ${msg.error.message}`.trim());
      this.calls.push({ method, tool, ms: Date.now() - t0, ok: true, at: t0 });
      return msg.result;
    } catch (e) { this.calls.push({ method, tool, ms: Date.now() - t0, ok: false, error: (e as Error).message.slice(0, 300), at: t0 }); throw e; }
  }
  async init() {
    if (this.server.protocolVersion) return this.server;
    const r = await this.rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'flexi-bughunter', version: '1.0.0' } }) as { protocolVersion?: string; serverInfo?: { name?: string; version?: string }; instructions?: string; capabilities?: Record<string, unknown> };
    this.server = { name: r.serverInfo?.name, version: r.serverInfo?.version, protocolVersion: r.protocolVersion, instructions: r.instructions, capabilities: r.capabilities };
    await this.post({ jsonrpc: '2.0', method: 'notifications/initialized' }).catch(() => {});
    return this.server;
  }
  async tools(): Promise<Tool[]> {
    await this.init(); const out: Tool[] = []; let cursor: string | undefined;
    for (let i = 0; i < 10; i++) { const r = await this.rpc('tools/list', cursor ? { cursor } : {}) as { tools?: Tool[]; nextCursor?: string }; out.push(...(r.tools || [])); if (!r.nextCursor) break; cursor = r.nextCursor; }
    return out;
  }
  async call(name: string, args: Record<string, unknown> = {}): Promise<{ text: string; isError: boolean; structured?: unknown }> {
    await this.init();
    const r = await this.rpc('tools/call', { name, arguments: args }, name) as { content?: { type: string; text?: string }[]; isError?: boolean; structuredContent?: unknown };
    return { text: (r.content || []).map((c) => (c.type === 'text' ? c.text || '' : `[${c.type}]`)).join('\n'), isError: !!r.isError, structured: r.structuredContent };
  }
  async ping(): Promise<number> { const t0 = Date.now(); await this.rpc('ping', {}); return Date.now() - t0; }
}

/** a read verb as the WHOLE first word of the name (get_x, list-x, getX, me) - "membership_ban" / "member_delete" are not reads */
const READ_VERB = /^(get|list|search|find|read|fetch|view|show|describe|count|check|status|whoami|me|info|help|lookup|query|preview|validate|export)(?=$|[_\-.A-Z])/;
/** any write verb anywhere in the name = never read-only (substring on purpose: safer to ask once too often) */
const WRITE_VERB = /(create|update|delete|remove|publish|send|set|add|edit|save|upload|import|duplicate|clone|generate|build|deploy|enable|disable|archive|restore|pay|charge|refund|cancel|assign|approve|reject|pause|resume|extend|revoke|withdraw|destroy)/i;
/** "ban" as a word (ban_member, member_ban, unban, banUser) - not "banner" */
const BAN_WORD = /(^|[_\-.])(un)?ban($|[_\-.A-Z])|[a-z](Un)?Ban($|[_\-.A-Z])|^(Un)?Ban($|[_\-.A-Z])|(^|[_\-.])(UN)?BAN($|[_\-.])/;
/** Is a tool safe to call without approval? Its readOnlyHint, else its name starts with a read verb and has no write verb. */
export function isReadOnly(t: Tool): boolean {
  if (t.annotations?.readOnlyHint === true) return true;
  if (t.annotations?.destructiveHint === true || t.annotations?.readOnlyHint === false) return false;
  return READ_VERB.test(t.name) && !WRITE_VERB.test(t.name) && !BAN_WORD.test(t.name);
}
