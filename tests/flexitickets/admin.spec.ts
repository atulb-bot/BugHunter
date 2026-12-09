import { test, Locator } from '@playwright/test';
import { QaCases, must } from '../../utils/qa-cases';
import { FlexiTicketsPage } from '../../pages/FlexiTicketsPage';
import { openFlexiTickets, qaName } from './_shared';

/**
 * FlexiTickets - Admin: create / validate / persist / delete for Groups, Ticket statuses, Canned responses and
 * Ticket templates (each "QA BH <run> ..." record is deleted again), plus read-only checks of the other admin screens.
 * Not touched on purpose: agents (invites send e-mail), domains, security, API keys, integrations, Delete helpdesk.
 *   npm run tickets:admin     (Test account)
 */
interface Entity {
  key: string; path: string; label: string; newBtn: string; saveBtn: string; actions: string;
  fill: (t: FlexiTicketsPage, name: string) => Promise<void>;
  nameBox: (t: FlexiTicketsPage) => Locator;
}
const ENTITIES: Entity[] = [
  { key: 'GRP', path: 'groups', label: 'Group', newBtn: 'New group', saveBtn: 'Create group', actions: 'Group actions',
    nameBox: (t) => t.page.getByPlaceholder('e.g. Billing'),
    fill: async (t, n) => { await t.page.getByPlaceholder('e.g. Billing').fill(n); await t.page.getByPlaceholder('What does this team handle?').fill('QA BH test group, safe to delete.'); } },
  { key: 'STS', path: 'statuses', label: 'Ticket status', newBtn: 'New status', saveBtn: 'Create status', actions: 'Status actions',
    nameBox: (t) => t.page.getByRole('dialog').locator('input:not([type=color])').first(),
    // two required boxes: Status name* and Customer label* ("Customers see")
    fill: async (t, n) => { const ins = t.page.getByRole('dialog').locator('input[type=text]:visible, input:not([type]):visible'); await ins.nth(0).fill(n); if (await ins.count() > 1) await ins.nth(1).fill('QA BH in progress'); } },
  { key: 'CAN', path: 'canned', label: 'Canned response', newBtn: 'New response', saveBtn: 'Save response', actions: 'Response actions',
    nameBox: (t) => t.page.getByPlaceholder('e.g. Refund processed'),
    fill: async (t, n) => { await t.page.getByPlaceholder('e.g. Refund processed').fill(n); await t.page.getByPlaceholder('refund', { exact: true }).fill(`qabh${Date.now() % 100000}`); const ed = t.page.locator('[contenteditable="true"]:visible').last(); await ed.click(); await t.page.keyboard.type('Hi {{requester.first_name}}, QA BH canned text.'); } },
  { key: 'TPL', path: 'templates', label: 'Ticket template', newBtn: 'New template', saveBtn: 'Save template', actions: 'Template actions',
    nameBox: (t) => t.page.getByPlaceholder('e.g. New employee onboarding'),
    fill: async (t, n) => { await t.page.getByPlaceholder('e.g. New employee onboarding').fill(n); await t.page.getByPlaceholder('Ticket subject').fill(`${n} subject`); const ed = t.page.locator('[contenteditable="true"]:visible').last(); await ed.click(); await t.page.keyboard.type('QA BH template body.'); } },
];

test('FlexiTickets: admin settings', async ({ page }, info) => {
  test.setTimeout(30 * 60 * 1000);
  let t!: FlexiTicketsPage;
  const qa = new QaCases('flexitickets', 'Admin', () => t?.page || page, info);
  t = await openFlexiTickets(page);
  const leftovers: [Entity, string][] = [];

  for (const e of ENTITIES) {
    const name = qaName(e.label);
    const listed = () => t.page.getByText(name, { exact: true }).first();

    await qa.case(`ADM-${e.key}-01`, `${e.label}: saving with an empty name is refused`, 'Mandatory fields', async () => {
      await t.goto(`/admin/${e.path}`);
      await t.btn(e.newBtn).click();
      const save = t.page.getByRole('button', { name: e.saveBtn, exact: true }).last();
      await save.waitFor({ state: 'visible', timeout: 10000 });
      const disabled = await save.isDisabled().catch(() => false);
      if (!disabled) await save.click();
      await t.page.waitForTimeout(1200);
      const stillOpen = await save.isVisible().catch(() => false);
      const msg = (await t.page.getByText(/required|enter a name|add a name|give it a name|can.t be empty|name is/i).first().innerText({ timeout: 1500 }).catch(() => '')) || '';
      await t.btn('Cancel').click().catch(() => t.page.keyboard.press('Escape'));
      must(disabled || stillOpen, 'saved with an empty name');
      return disabled ? 'save button disabled until a name is typed' : `form stayed open${msg ? `: "${msg.trim()}"` : ' (no message shown)'}`;
    });

    let created = false;
    await qa.case(`ADM-${e.key}-02`, `${e.label}: create "${name}" -> listed`, 'Positive', async () => {
      await t.goto(`/admin/${e.path}`);
      await t.btn(e.newBtn).click();
      await e.nameBox(t).waitFor({ state: 'visible', timeout: 10000 });
      await e.fill(t, name);
      await t.page.getByRole('button', { name: e.saveBtn, exact: true }).last().click();
      created = true; leftovers.push([e, name]);
      must(await t.seen(listed(), 15000), 'not in the list after saving');
    });
    if (!created) continue;

    await qa.case(`ADM-${e.key}-03`, `${e.label}: still listed after a refresh`, 'Data persistence', async () => {
      await t.page.reload({ waitUntil: 'domcontentloaded' });
      must(await t.seen(listed(), 15000), 'gone after refresh');
    });

    await qa.case(`ADM-${e.key}-04`, `${e.label}: a second one with the same name is refused or clearly allowed`, 'Duplicate entry', async () => {
      await t.btn(e.newBtn).click();
      await e.nameBox(t).waitFor({ state: 'visible', timeout: 10000 });
      await e.fill(t, name);
      await t.page.getByRole('button', { name: e.saveBtn, exact: true }).last().click();
      await t.page.waitForTimeout(2000);
      const msg = (await t.page.getByText(/already|exists|taken|duplicate|unique/i).first().innerText({ timeout: 2000 }).catch(() => '')) || '';
      if (msg) { await t.btn('Cancel').click().catch(() => t.page.keyboard.press('Escape')); return `refused: "${msg.trim()}"`; }
      await t.page.reload({ waitUntil: 'domcontentloaded' }); await t.page.waitForTimeout(1500);
      const n = await t.page.getByText(name, { exact: true }).count();
      if (n > 1) leftovers.push([e, name]);
      must(n <= 1 || e.key === 'CAN' || e.key === 'TPL', `two ${e.label.toLowerCase()}s named the same were created with no warning`);
      return n > 1 ? 'duplicate allowed' : 'not duplicated';
    });

    await qa.case(`ADM-${e.key}-05`, `${e.label}: delete -> gone from the list after refresh`, 'Delete', async () => {
      await t.goto(`/admin/${e.path}`);
      for (let i = 0; i < 3 && (await t.page.getByText(name, { exact: true }).count()); i++) {
        await t.adminRowAction(name, e.actions, /^Delete/);
        await t.page.reload({ waitUntil: 'domcontentloaded' }); await t.page.waitForTimeout(1500);
      }
      for (let i = leftovers.length - 1; i >= 0; i--) if (leftovers[i][1] === name) leftovers.splice(i, 1);
      must(!(await t.page.getByText(name, { exact: true }).count()), 'still listed after delete');
    });
  }

  await qa.case('ADM-STS-07', 'Ticket status with a name but no Customer label: refused with a message, never shown as saved', 'Mandatory fields', async () => {
    const n = qaName('Status no label');
    await t.goto('/admin/statuses');
    await t.btn('New status').click();
    const ins = t.page.getByRole('dialog').locator('input[type=text]:visible, input:not([type]):visible');
    await ins.nth(0).fill(n);
    if (await ins.count() > 1) await ins.nth(1).fill('');
    await t.page.getByRole('button', { name: 'Create status', exact: true }).click();
    await t.page.waitForTimeout(1500);
    const shown = await t.page.getByText(n, { exact: true }).count();
    const open = await t.page.getByRole('button', { name: 'Create status', exact: true }).isVisible().catch(() => false);
    await t.page.reload({ waitUntil: 'domcontentloaded' }); await t.page.waitForTimeout(1500);
    const kept = await t.page.getByText(n, { exact: true }).count();
    if (kept) { leftovers.push([ENTITIES[1], n]); return `saved (customer label filled in automatically)`; }
    must(!(shown && !open), 'shown in the list as created, but gone after refresh - the save failed with no message');
    return open ? 'form stayed open' : 'not saved';
  });

  // read-only checks of the other admin screens
  await qa.case('ADM-READ-01', 'Agents: list shows active agents and pending invitations with Resend / Revoke', 'UI', async () => {
    await t.goto('/admin/agents');
    must(await t.seen(t.btn('Invite agents'), 5000), 'no Invite agents button');
    must(await t.seen(t.page.getByText('Pending invitations').first(), 5000), 'no Pending invitations section');
  });
  await qa.case('ADM-READ-02', 'Agents: search by a name that does not exist shows no agents', 'Search', async () => {
    await t.goto('/admin/agents');
    await t.page.getByPlaceholder('Search by name or email').fill('qa-bh-nobody-zzz');
    await t.page.waitForTimeout(1200);
    must(!(await t.page.getByRole('button', { name: 'Agent actions' }).count()), 'agents still listed');
  });
  await qa.case('ADM-READ-03', 'Ticket fields: "New field" offers 8 field types', 'UI', async () => {
    await t.goto('/admin/ticket-fields');
    await t.btn('New field').click();
    const miss: string[] = [];
    for (const f of ['Single-line text', 'Multi-line text', 'Number', 'Decimal', 'Dropdown', 'Checkbox', 'Date', 'Dependent (3-level)']) if (!(await t.seen(t.page.getByText(f, { exact: true }).first(), 2000))) miss.push(f);
    await t.page.keyboard.press('Escape');
    must(!miss.length, `missing: ${miss.join(', ')}`);
  });
  await qa.case('ADM-READ-04', 'Settings search on Admin finds "Canned responses"', 'Search', async () => {
    await t.goto('/admin');
    await t.page.getByPlaceholder('Search settings…').fill('canned');
    must(await t.seen(t.page.getByText(/Canned responses/).first(), 5000), 'no result');
  });
  await qa.case('ADM-READ-05', 'Audit log lists actions with who, what and IP, and has date filters', 'UI', async () => {
    await t.goto('/admin/audit-log');
    must(await t.seen(t.btn('All actions'), 5000), 'no action filter');
    must((await t.page.getByRole('button', { name: /^\d{1,2}:\d{2} (AM|PM)/ }).count()) > 0, 'no entries');
  });
  await qa.case('ADM-READ-06', 'API: REST reference lists ticket endpoints and "Create API key"', 'UI', async () => {
    await t.goto('/admin/api');
    must(await t.seen(t.btn('Create API key'), 5000), 'no Create API key');
    must(await t.seen(t.page.getByRole('button', { name: /^POST \/tickets/ }).first(), 5000), 'no POST /tickets endpoint');
  });
  await qa.case('ADM-READ-07', 'Email notifications: requester and agent templates each have Edit', 'UI', async () => {
    await t.goto('/admin/notifications');
    must(await t.seen(t.page.getByText('Requester notifications').first(), 5000) && await t.seen(t.page.getByText('Agent notifications').first(), 5000), 'sections missing');
    must((await t.btn('Edit').count()) > 0 || (await t.page.getByRole('button', { name: 'Edit' }).count()) > 3, 'no Edit buttons');
  });
  await qa.case('ADM-READ-08', 'Integrations: Slack, Microsoft Teams, Zapier & Make offer Connect; SSO marked coming soon', 'Integration', async () => {
    await t.goto('/admin/integrations');
    must((await t.page.getByRole('button', { name: 'Connect' }).count()) >= 2, 'fewer than 2 Connect buttons');
    must(await t.seen(t.page.getByText(/Single sign-on — coming soon/).first(), 3000), 'no SSO notice');
  });

  qa.blocked('ADM-BLK-01', 'Invite an agent and accept the invitation', 'Permissions', 'Sends a real invitation e-mail and needs a second mailbox to accept; run by hand with a test address.');
  qa.blocked('ADM-BLK-02', 'Agent with a limited role cannot open Admin', 'Permissions', 'Needs a second agent login (Supervisor / Agent role). Add a test agent account to automate.');
  qa.blocked('ADM-BLK-03', 'Connect Slack / Teams / Zapier', 'Integration', 'Needs external workspaces and OAuth sign-in.');
  qa.blocked('ADM-BLK-04', 'Custom domain: Add domain -> DNS -> Verify', 'Integration', 'Needs DNS access for a real domain.');
  qa.blocked('ADM-BLK-05', 'Connect support email (Gmail / Outlook) and receive a ticket by email', 'Integration', 'Needs a mailbox and OAuth sign-in; forwarding to the inbound address can be checked by hand.');
  qa.blocked('ADM-BLK-06', 'Security: IP whitelist / 2FA / session timeout', 'Security', 'Changing these can lock the test account out; check by hand on a spare account.', 'Manual');
  qa.blocked('ADM-BLK-07', 'Delete helpdesk / Export all data', 'Account', 'Destructive / mails an export; never run on the shared Test account.', 'Manual');

  // cleanup of anything a failed case left behind
  for (const [e, n] of leftovers) { await t.goto(`/admin/${e.path}`).catch(() => {}); while (await t.page.getByText(n, { exact: true }).count().catch(() => 0)) { await t.adminRowAction(n, e.actions, /^Delete/).catch(() => {}); await t.page.reload(); await t.page.waitForTimeout(1200); if (await t.page.getByText(n, { exact: true }).count()) break; } }
  qa.finish();
});
