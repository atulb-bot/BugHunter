/**
 * Structured QA Test Logger.
 * Automatically masks sensitive credential strings in logs.
 */
export class Logger {
  private static sanitize(message: string): string {
    return message
      .replace(/([a-zA-Z0-9_.+-]+@[a-zA-Z0-9-]+\.[a-zA-Z0-9-.]+)/g, '***@***.com')
      .replace(/(password["']?\s*[:=]\s*["']?)([^"'&\s]+)/gi, '$1******')
      // only real card numbers (Luhn-valid): 13-digit timestamps / ids in URLs and names stay readable
      .replace(/\b(?:\d[ -]*?){13,16}\b/g, (m) => (Logger.luhn(m.replace(/\D/g, '')) ? '************4242' : m));
  }

  private static luhn(d: string): boolean {
    if (d.length < 13 || d.length > 19) return false;
    let sum = 0;
    for (let i = 0; i < d.length; i++) { let n = Number(d[d.length - 1 - i]); if (i % 2) { n *= 2; if (n > 9) n -= 9; } sum += n; }
    return sum % 10 === 0;
  }

  /** An email for console output: first letter + the "+tag" (enough to find the order), domain hidden. a***+x7k2@***.com */
  public static maskEmail(email: string): string {
    const m = String(email || '').match(/^([^@+]*)(\+[^@]*)?@(.+)$/);
    if (!m) return email ? '***' : '';
    return `${m[1].slice(0, 1)}***${m[2] || ''}@***.${m[3].split('.').pop()}`;
  }

  public static info(tag: string, message: string): void {
    console.log(`[${tag.toUpperCase()}] ${this.sanitize(message)}`);
  }

  public static warn(tag: string, message: string): void {
    console.warn(`⚠️ [${tag.toUpperCase()}] ${this.sanitize(message)}`);
  }

  public static error(tag: string, message: string): void {
    console.error(`❌ [${tag.toUpperCase()}] ${this.sanitize(message)}`);
  }

  public static diagnosticBlock(details: {
    funnel: string;
    step: string;
    action: string;
    url: string;
    project: string;
    product: string;
    error?: string;
  }): void {
    console.error('\n' + '='.repeat(60));
    console.error('🛑 STUCK ON / AUTOMATION DIAGNOSTIC FAILURE');
    console.error('='.repeat(60));
    console.error(`Funnel:   ${details.funnel}`);
    console.error(`Step:     ${details.step}`);
    console.error(`Action:   ${details.action}`);
    console.error(`URL:      ${details.url}`);
    console.error(`Project:  ${details.project}`);
    console.error(`Product:  ${details.product}`);
    if (details.error) {
      console.error(`Error:    ${this.sanitize(details.error)}`);
    }
    console.error('='.repeat(60) + '\n');
  }
}