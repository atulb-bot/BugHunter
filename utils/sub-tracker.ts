import * as fs from 'fs';
import * as path from 'path';

/**
 * Subscriptions to check LATER (renewal day, grace period, emails): written by the subscription tests, shown on the
 * dashboard's Subscriptions tab with reminders (dashboard/subscriptions.json - personal, git-ignored, never in the team build).
 */
export interface SubCheck { id: string; label: string; due: string; done?: boolean; notified?: boolean; note?: string }
export interface TrackedSub {
  id: string; created: string; profile: string; product: string; productId?: string; manageUrl?: string;
  buyer: string; subscriptionId?: string; renewal: 'manual' | 'auto'; frequency: string; price: string; currency: string;
  started: string; nextPayment: string; graceDays?: number; trialDays?: number; runId?: string; notes?: string;
  status?: string; checks: SubCheck[];
}

export const TRACKER_FILE = path.resolve(__dirname, '..', 'dashboard', 'subscriptions.json');

export function loadTracked(): TrackedSub[] { try { return JSON.parse(fs.readFileSync(TRACKER_FILE, 'utf8')); } catch { return []; } }
export function saveTracked(list: TrackedSub[]) { fs.writeFileSync(TRACKER_FILE, JSON.stringify(list, null, 2)); }

const at = (d: Date, days: number, hour: number) => { const x = new Date(d); x.setDate(x.getDate() + days); x.setHours(hour, 0, 0, 0); return x.toISOString(); };

/** The checks to do later for one subscription (what to look at, and when the reminder fires). */
export function checksFor(s: Pick<TrackedSub, 'renewal' | 'nextPayment' | 'graceDays' | 'trialDays' | 'buyer' | 'frequency'>): SubCheck[] {
  const due = new Date(s.nextPayment);
  const grace = s.graceDays ?? 7;
  const list: SubCheck[] = [];
  if (s.trialDays) list.push({ id: 'trial-ending', label: `"Your free trial ends soon" email for ${s.buyer}; "free trial is ending" row in the sheet`, due: at(due, -1, 10) });
  if (s.renewal === 'manual') {
    list.push(
      { id: 'reminder-email', label: `Renewal reminder email ("...is due for renewal", Pay now link) arrived for ${s.buyer}`, due: at(due, -1, 10) },
      { id: 'due-day', label: 'Due date: nothing charged automatically; status shows payment due / past due; payment-due email received', due: at(due, 0, 12) },
      { id: 'pay-renewal', label: 'Pay from the email link: status active, Cycles Billed 2, Payments shows the renewal, next date +1 cycle; "subscription is renewed" row in the sheet', due: at(due, 0, 12) },
      { id: 'grace-expiry', label: `Not paid: after the ${grace}-day grace period the subscription expires, access is removed, "subscription has ended" email + "expires" row in the sheet`, due: at(due, grace + 1, 12) },
    );
  } else {
    list.push(
      { id: 'auto-charged', label: 'Stripe charged the renewal by itself: Cycles Billed 2, Payments shows a renewal, receipt email, "subscription is renewed" row in the sheet, next date +1 cycle', due: at(due, 0, 18) },
      { id: 'auto-next', label: 'One cycle later: the second automatic renewal also went through', due: at(due, 2, 18) },
    );
  }
  return list;
}

/** Adds (or replaces, same subscription id) a subscription to watch. */
export function trackSubscription(s: Omit<TrackedSub, 'id' | 'created' | 'checks'> & { checks?: SubCheck[] }): TrackedSub {
  const list = loadTracked();
  const entry: TrackedSub = { id: `sub_${Date.now().toString(36)}`, created: new Date().toISOString(), ...s, checks: s.checks || checksFor(s) };
  const i = list.findIndex((x) => x.subscriptionId && x.subscriptionId === s.subscriptionId);
  if (i >= 0) { entry.id = list[i].id; list[i] = entry; } else list.unshift(entry);
  saveTracked(list.slice(0, 300));
  return entry;
}
