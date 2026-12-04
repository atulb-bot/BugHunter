import * as fs from 'fs';
import * as path from 'path';
import { PROFILE } from './account-profile';

/**
 * BUMP TEMPLATES (Add bump -> step 3 "Design" -> CHOOSE A BUMP TEMPLATE).
 * The app has 72 built-in templates (1 "Default" + 71 "Preset"; explored 2026-12-04) plus the account's own
 * "My Templates". The Default one is the starting design (never applied, see STARTING_BUMP_TEMPLATE). Every bump a test creates takes the NEXT UNUSED template of this list, so each run of any
 * script shows a different design; when every template was used once the rotation starts again (new random order).
 *
 * Rotation is kept per profile in state/bump-templates-<profile>.json (git-ignored).
 * Env BUMP_TEMPLATE:
 *   unset / "auto" -> rotate (default)
 *   "off"          -> skip the Design step (the bump keeps the app's default design, as before)
 *   "<name>"       -> always this template (exact card name, e.g. "Teal Stripe Banner")
 */
export const BUMP_TEMPLATES: readonly string[] = [
  'Yes Bar Red Offer', 'Yellow Headbar Dashed Frame', 'Mint Exclusive Offer Card', 'Red Arrow Callout', 'Modern Pill Badge Card',
  'Teal Stripe Banner', 'Charcoal Gold Bundle', 'Hairline Orange Accent', 'Compact Black Add Row', 'Green Dashed Image Right',
  'Cream Value Stack', 'Teal Ribbon Dashed Portrait', 'Cream Card Inline Tag', 'Mint Frame Product Row', 'Green Tile Save Pill',
  'Pastel Cream Dotted', 'Indigo Split Header', 'Aqua Dashed Highlighter', 'Add-on Card Plus Tile', 'Emerald Includes Grid',
  'Lemon Alert Expiry', 'Honey Yellow Price Row', 'Green Check One-Time Line', 'Blue Header Strip Showcase', 'Cobalt Dashed Last Chance',
  'Midnight Orange Checklist', 'Ivory Serif Add-On', 'Magenta Framed Card', 'Blush Dashed Centred', 'Thumbnail Discount Tag',
  'Sand Dashed Teal Kit', 'Coral Arrow Italic Yes', 'Aqua Dashed Image Stack', 'Greige Wait More Note', 'Linen Serif Bullet Card',
  'Blush P.S. Sparkle Letter', 'Siren Dashed Claim Pill', 'Emerald One-Line Price Tab', 'Slate Panel Thumb Left', 'Orchid Band Two-Tone',
  'Cream Dashed Price Link', 'Blue Outline Add-On', 'Soft Gray Panel', 'Orange Dashed Story', 'Violet Dashed Gold Header',
  'Sand Card Price Footer', 'Pastel Craft Sticker', 'Coral Coupon Deal', 'Rose Feature Card Stack', 'FlexiFunnels Modern',
  'Peach Plus Card', 'Cream Card Affirm Bar', 'Flashy Bolt Claim', 'Green Add To Purchase', 'Blue Dashed Unlock',
  'Butter Yellow Arrow Card', 'Blue Header Band Card', 'Add To Purchase Plus', 'Amber Badge Add-On', 'Gold Outline Compact Row',
  'Violet Dashed Toggle Row', 'Burst Label Bullet Upgrade', 'Grey Panel Long-Form', 'Mint Dashed Highlight', 'Amber Dashed One-Time',
  'Blush Coupon Deal', 'Blinking Arrow Image Left', 'Mint Panel Yes Strip', 'Steel Blue Panel Button', 'Blue Band Product Row',
  'Teal Strip Take It', 'Amber Dashed Double Frame',
];

/** The design every new bump starts with. Applying / re-applying it FREEZES the Add bump page (seen 2026-12-04: the
 *  click never returns), so the rotation never picks it and asking for it by name just keeps the starting design. */
export const STARTING_BUMP_TEMPLATE = 'Yes Bar Red Offer';

interface RotationState { order: string[]; used: string[]; missing: string[]; history: { at: string; template: string; bump: string }[] }

const STATE_FILE = () => path.resolve(process.cwd(), 'state', `bump-templates-${PROFILE}.json`);
const shuffle = <T>(a: T[]): T[] => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };

function read(): RotationState {
  try {
    const s = JSON.parse(fs.readFileSync(STATE_FILE(), 'utf8')) as Partial<RotationState>;
    return { order: s.order || [], used: s.used || [], missing: s.missing || [], history: s.history || [] };
  } catch { return { order: [], used: [], missing: [], history: [] }; }
}
function write(s: RotationState): void {
  try { fs.mkdirSync(path.dirname(STATE_FILE()), { recursive: true }); s.history = s.history.slice(-300); fs.writeFileSync(STATE_FILE(), JSON.stringify(s, null, 2)); } catch { /* rotation is best-effort */ }
}

/** "off" = keep the app's default design; a fixed name from BUMP_TEMPLATE; otherwise null (= rotate). */
export function bumpTemplateSetting(): 'off' | 'auto' | string {
  const v = (process.env.BUMP_TEMPLATE || '').trim();
  if (!v || /^auto$/i.test(v)) return 'auto';
  if (/^(off|none|no|0|false)$/i.test(v)) return 'off';
  return v;
}

/**
 * The next template nobody used yet (in this profile's current cycle). It is RESERVED at once (marked used), so two
 * bumps in the same run never get the same one; `skip` = names to avoid this time (e.g. not found on this account).
 */
export function nextBumpTemplate(skip: string[] = []): string {
  const s = read();
  const pool = BUMP_TEMPLATES.filter((t) => t !== STARTING_BUMP_TEMPLATE && !s.missing.includes(t));
  const all = pool.length ? pool : BUMP_TEMPLATES.filter((t) => t !== STARTING_BUMP_TEMPLATE);
  // a new cycle (or the list changed): new random order
  if (!s.order.length || s.order.some((t) => !all.includes(t)) || all.some((t) => !s.order.includes(t))) { s.order = shuffle(all); s.used = s.used.filter((t) => all.includes(t)); }
  let next = s.order.find((t) => !s.used.includes(t) && !skip.includes(t));
  if (!next) { s.used = []; s.order = shuffle(all); next = s.order.find((t) => !skip.includes(t)) || s.order[0]; }
  s.used.push(next);
  write(s);
  return next;
}

/** After the bump was created: remember which template it got (state history, shown by the template test). */
export function recordBumpTemplate(template: string, bump: string): void {
  const s = read();
  if (!s.used.includes(template)) s.used.push(template);
  s.history.push({ at: new Date().toISOString(), template, bump });
  write(s);
}

/** The template card is not on this account (renamed / removed): never pick it again until the list is edited. */
export function markBumpTemplateMissing(template: string): void {
  const s = read();
  if (!s.missing.includes(template)) s.missing.push(template);
  write(s);
}

/** Where the rotation stands (for logs): used in this cycle / total. */
export function bumpTemplateProgress(): { used: number; total: number } {
  const s = read();
  return { used: s.used.length, total: BUMP_TEMPLATES.length - 1 - s.missing.length };
}
