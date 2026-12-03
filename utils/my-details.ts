import * as fs from 'fs';
import * as path from 'path';

/**
 * Personal details for whoever runs the tests: my-details.json in the project folder
 * (each team member keeps their own; it is not shared through git).
 * New copy of the project? Copy my-details.example.json to my-details.json and edit it.
 */
export interface MyDetails {
  loginEmail: string;    // FlexiFunnels account the tests log in with
  loginPassword: string;
  testEmail: string;     // test sign-ups use this with +aliases: you+abc123@company.com
  firstName: string;
  phone: string;
  city: string;
}

const ROOT = path.resolve(__dirname, '..');
const DEFAULTS: MyDetails = { loginEmail: '', loginPassword: '', testEmail: '', firstName: 'QA', phone: '9876543210', city: '' };

function load(): MyDetails {
  for (const f of ['my-details.json', 'my-details.example.json']) {
    const file = path.join(ROOT, f);
    if (!fs.existsSync(file)) continue;
    // a my-details.json that EXISTS but can't be read (JSON typo) must stop the run - never silently use the example
    let data: Record<string, unknown>;
    try { data = JSON.parse(fs.readFileSync(file, 'utf8')); }
    catch (e) { throw new Error(`${f} is not valid JSON (${String((e as Error).message).split('\n')[0]}). Fix the file - check for a missing comma or quote.`); }
    {
      if (f !== 'my-details.json') console.log('>>> my-details.json not found - using my-details.example.json. Copy it to my-details.json and put your details in it.');
      return { ...DEFAULTS, ...Object.fromEntries(Object.entries(data).filter(([k, v]) => !k.startsWith('_') && typeof v === 'string' && v !== '')) } as MyDetails;
    }
  }
  return DEFAULTS;
}

export const ME: MyDetails = load();
let warnedNoEmail = false;

/** A unique test email on your own address: testEmail = a.b@x.com -> a.b+<suffix>@x.com */
export function testEmail(suffix?: string): string {
  const [localRaw, domain] = (ME.testEmail || ME.loginEmail || '').split('@');
  if (!localRaw || !domain) {
    // never build "x+abc@undefined": a clear message instead (test-credentials builds one at load time, so no throw here)
    if (!warnedNoEmail) { warnedNoEmail = true; console.log('>>> ⚠️ my-details.json has no testEmail (or loginEmail) - test buyers use @example.com. Put your email in my-details.json "testEmail".'); }
    const s0 = suffix ?? Math.random().toString(36).slice(2, 10);
    return `qa+${s0}@example.com`;
  }
  const local = localRaw.split('+')[0];
  const s = suffix ?? Array.from({ length: 8 }, () => 'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(Math.random() * 36)]).join('');
  return `${local}+${s}@${domain}`;
}
