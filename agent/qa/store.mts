/**
 * QA LAB STORE - everything the bug-sheet -> test-case -> run -> report workflow keeps, as JSON files in qa-data/
 * (git-ignored: it holds bug data). Survives restarts. Writes are atomic (temp file + rename).
 *
 *   qa-data/uploads.json    files that were uploaded (metadata; the files themselves in qa-data/files/<uploadId>/)
 *   qa-data/bugs.json       extracted bugs (+ their AI analysis), each with its source file / sheet / row / cells
 *   qa-data/cases.json      test cases (draft / approved / rejected), their automation mapping, readiness and runs
 *   qa-data/suites.json     saved regression suites
 *   qa-data/knowledge.json  product knowledge: modules, routes, screens, coverage (agent/qa/knowledge.mts)
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ROOT } from '../lib/env.mts';

export const QA_DIR = path.resolve(ROOT, process.env.QA_DATA_DIR || 'qa-data');
export const FILES_DIR = path.join(QA_DIR, 'files');

export interface SourceRef { file: string; sheet?: string; row?: number; table?: number; page?: number; cells?: Record<string, string> }
export interface Upload { id: string; name: string; size: number; kind: string; at: number; status: 'processed' | 'failed'; bugs: number; warnings: string[];
  sheets?: { name: string; rows: number; bugs: number; headerRow?: number; hiddenRows?: number; tables?: number }[]; images?: string[]; error?: string; preview?: string }
export type Automation = 'high' | 'medium' | 'low' | 'manual';
export interface Analysis {
  module: string; feature: string; journey: string; risk: 'critical' | 'high' | 'medium' | 'low'; severity: string; priority: string;
  rootCause: string; confidence: 'high' | 'medium' | 'low'; relatedModules: string[]; impact: string; preconditions: string[];
  missing: string[]; strategy: string; automation: Automation; evidence: string[]; relatedFlows: string[]; model: string; at: number;
}
export interface Bug {
  id: string; uploadId: string; sourceId: string; title: string; description: string; steps: string; expected: string; actual: string;
  severity: string; priority: string; status: string; environment: string; module: string; url: string; browser: string;
  comments: string; extra: Record<string, string>; links: string[]; images: string[]; source: SourceRef; warnings: string[];
  createdAt: number; analysis?: Analysis; duplicates?: string[]; related?: string[];
}
export type Readiness = 'Ready' | 'Needs Configuration' | 'Needs Credentials' | 'Needs Test Data' | 'Needs Selector Discovery' | 'Needs Human Review' | 'Manual Only' | 'Blocked';
export interface Step { action: string; expected: string }
export interface TestCase {
  id: string; bugId: string; title: string; objective: string; type: string; priority: string; severity: string; risk: string;
  module: string; feature: string; preconditions: string[]; environment: string; testData: string; steps: Step[]; finalExpected: string;
  tags: string[]; reasoning: string; evidence: string[]; automationFeasible: Automation;
  mapping: { kind: 'flow' | 'generated' | 'none'; script?: string; file?: string; fields?: Record<string, string>; note?: string };
  readiness: Readiness; readinessWhy: string; status: 'draft' | 'approved' | 'rejected'; source: SourceRef; createdAt: number; updatedAt: number;
  runs: { id: string; at: number }[]; manual?: boolean; reviewNotes?: string[];
}
export interface Suite { id: string; name: string; kind: 'smoke' | 'critical' | 'bug' | 'module' | 'full' | 'custom'; caseIds: string[]; note?: string; createdAt: number; updatedAt: number }

function readJson<T>(file: string, fallback: T): T { try { return JSON.parse(fs.readFileSync(path.join(QA_DIR, file), 'utf8')) as T; } catch { return fallback; } }
function writeJson(file: string, data: unknown) {
  fs.mkdirSync(QA_DIR, { recursive: true });
  const target = path.join(QA_DIR, file), tmp = `${target}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 1)); fs.renameSync(tmp, target);
}
export const newId = (prefix: string) => `${prefix}-${Date.now().toString(36).toUpperCase()}${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

export const uploads = { all: () => readJson<Upload[]>('uploads.json', []), save: (l: Upload[]) => writeJson('uploads.json', l) };
export const bugs = { all: () => readJson<Bug[]>('bugs.json', []), save: (l: Bug[]) => writeJson('bugs.json', l) };
export const cases = { all: () => readJson<TestCase[]>('cases.json', []), save: (l: TestCase[]) => writeJson('cases.json', l) };
export const suites = { all: () => readJson<Suite[]>('suites.json', []), save: (l: Suite[]) => writeJson('suites.json', l) };

/** Update one record by id (read - change - write). Returns the updated record or null. */
export function updateOne<T extends { id: string }>(table: { all: () => T[]; save: (l: T[]) => void }, id: string, change: (x: T) => void): T | null {
  const list = table.all(); const x = list.find((r) => r.id === id); if (!x) return null;
  change(x); table.save(list); return x;
}
