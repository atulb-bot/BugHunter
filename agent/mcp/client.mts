/**
 * Minimal MCP client (Streamable HTTP, JSON-RPC 2.0 over fetch - no SDK needed) for the FlexiFunnels / FlexiMembership
 * MCP servers. Used only when an address + access token are configured in .env:
 *   FF_MCP_URL / FF_MCP_TOKEN   (FlexiFunnels)        FM_MCP_URL / FM_MCP_TOKEN   (FlexiMembership)
 * Without them the agent layer runs in "agent mode": it writes a request file and Claude does the MCP calls in a
 * Claude Code session where the connectors are signed in (see .claude/commands/mcp-verify.md).
 */
import '../lib/env.mts';

export type Server = 'flexifunnels' | 'fleximembership';
export interface ToolInfo { name: string; description?: string; inputSchema?: unknown }

const cfg = (s: Server) => (s === 'flexifunnels'
  ? { url: process.env.FF_MCP_URL, token: process.env.FF_MCP_TOKEN }
  : { url: process.env.FM_MCP_URL, token: process.env.FM_MCP_TOKEN });
export const clientConfigured = (s: Server) => !!(cfg(s).url && cfg(s).token);

export class McpClient {
  private sessionId = '';
  private nextId = 1;
  private ready = false;
  private server: Server;
  constructor(server: Server) { this.server = server; } // (no parameter properties: Node runs this file by stripping types only)

  private async rpc(method: string, params?: unknown, notify = false): Promise<unknown> {
    const { url, token } = cfg(this.server);
    if (!url || !token) throw new Error(`${this.server} MCP is not configured (set ${this.server === 'flexifunnels' ? 'FF' : 'FM'}_MCP_URL and _TOKEN in .env)`);
    const body = notify ? { jsonrpc: '2.0', method, params } : { jsonrpc: '2.0', id: this.nextId++, method, params };
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${token}`,
        'MCP-Protocol-Version': '2025-06-18', ...(this.sessionId ? { 'Mcp-Session-Id': this.sessionId } : {}) },
      body: JSON.stringify(body),
    });
    const sid = res.headers.get('mcp-session-id'); if (sid) this.sessionId = sid;
    if (notify) return null;
    if (!res.ok) throw new Error(`${this.server} MCP ${method}: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
    const type = res.headers.get('content-type') || '';
    let msg: { result?: unknown; error?: { message: string } } | null = null;
    if (type.includes('text/event-stream')) {
      // the reply comes as server-sent events: take the "data:" message that answers our id
      for (const block of (await res.text()).split(/\r?\n\r?\n/)) {
        const data = block.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('');
        if (!data) continue;
        try { const m = JSON.parse(data); if ('result' in m || 'error' in m) { msg = m; break; } } catch { /* keep looking */ }
      }
    } else msg = await res.json();
    if (!msg) throw new Error(`${this.server} MCP ${method}: no answer`);
    if (msg.error) throw new Error(`${this.server} MCP ${method}: ${msg.error.message}`);
    return msg.result;
  }

  async init() {
    if (this.ready) return;
    await this.rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'qa-agent-layer', version: '1.0.0' } });
    await this.rpc('notifications/initialized', {}, true);
    this.ready = true;
  }
  async listTools(): Promise<ToolInfo[]> { await this.init(); return ((await this.rpc('tools/list', {})) as { tools?: ToolInfo[] }).tools || []; }
  /** Calls a tool; returns the text of its answer (MCP tool results are content blocks). */
  async call(name: string, args: Record<string, unknown> = {}): Promise<string> {
    await this.init();
    const r = (await this.rpc('tools/call', { name, arguments: args })) as { content?: { type: string; text?: string }[]; isError?: boolean; structuredContent?: unknown };
    const text = r.structuredContent ? JSON.stringify(r.structuredContent) : (r.content || []).map((c) => c.text || '').join('\n');
    if (r.isError) throw new Error(`${name}: ${text.slice(0, 300)}`);
    return text;
  }
}
