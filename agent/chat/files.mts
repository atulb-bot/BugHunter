/**
 * ATTACHMENTS for the BugHunter chat: screenshots (the models look at the UI) and voice notes in Hindi or English
 * (transcribed + translated by Gemini, then any model works from the text). Stored in agent-reports/chats/files/
 * (git-ignored). A file is referenced from a chat message by its id.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { REPORTS_DIR } from '../lib/env.mts';
import { geminiGenerate, hasGeminiKey, parseJson } from '../lib/llm.mts';

export interface ChatFile { id: string; name: string; mime: string; kind: 'image' | 'audio'; size: number; at: number; transcript?: string; lang?: string; english?: string; error?: string }
export const FILES_DIR = () => path.join(REPORTS_DIR, 'chats', 'files');
export const MAX_UPLOAD = 20 * 1024 * 1024;
const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif',
  'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/wave': 'wav',
  'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/m4a': 'm4a', 'audio/aac': 'aac', 'audio/flac': 'flac', 'video/webm': 'webm' };
export const kindOf = (mime: string): 'image' | 'audio' | null => (/^image\/(png|jpeg|webp|gif)$/.test(mime) ? 'image' : EXT[mime] && /^(audio|video\/webm)/.test(mime) ? 'audio' : null);

const metaFile = (id: string) => path.join(FILES_DIR(), `${id.replace(/[^\w-]/g, '')}.json`);
export function fileMeta(id: string): ChatFile | null { try { return JSON.parse(fs.readFileSync(metaFile(id), 'utf8')); } catch { return null; } }
export function filePath(f: ChatFile): string { return path.join(FILES_DIR(), `${f.id}.${EXT[f.mime] || 'bin'}`); }
export function saveFileMeta(f: ChatFile) { fs.writeFileSync(metaFile(f.id), JSON.stringify(f, null, 1)); }

/** Saves an upload. Throws on a type that is not an image / audio, or a file that is too big. */
export function saveUpload(buf: Buffer, name: string, mime: string): ChatFile {
  const m = String(mime || '').split(';')[0].trim().toLowerCase();
  const kind = kindOf(m);
  if (!kind) throw new Error(`Only screenshots (PNG, JPG, WEBP, GIF) and audio (MP3, WAV, M4A, OGG, WEBM) - not ${m || 'this file type'}`);
  if (!buf.length) throw new Error('empty file');
  if (buf.length > MAX_UPLOAD) throw new Error(`file too big (${Math.round(buf.length / 1048576)} MB, max 20 MB)`);
  fs.mkdirSync(FILES_DIR(), { recursive: true });
  const f: ChatFile = { id: `f${Date.now().toString(36)}${crypto.randomBytes(3).toString('hex')}`, name: path.basename(String(name || `${kind}.${EXT[m]}`)).slice(0, 80), mime: m, kind, size: buf.length, at: Date.now() };
  fs.writeFileSync(filePath(f), buf); saveFileMeta(f);
  return f;
}
export const fileBase64 = (f: ChatFile) => fs.readFileSync(filePath(f)).toString('base64');

/** Voice note -> { lang, transcript (as spoken), english }. Gemini understands Hindi, English and Hinglish audio. */
export async function transcribe(f: ChatFile): Promise<ChatFile> {
  if (f.transcript || f.kind !== 'audio') return f;
  if (!hasGeminiKey()) { f.error = 'voice notes need GEMINI_API_KEY in .env (Gemini listens to the audio)'; saveFileMeta(f); return f; }
  const prompt = 'This is a voice note from a QA tester about the FlexiFunnels web app (funnels, products, checkout, bumps, coupons, memberships, affiliates). ' +
    'It may be in Hindi, English or a mix (Hinglish). Transcribe it exactly as spoken (Hindi in Devanagari or as spoken), then translate it into clear English, ' +
    'keeping product words as they are (funnel, checkout, bump, coupon, OTO, upsell...). Answer JSON only: {"lang":"Hindi|English|Hinglish|...","transcript":"","english":""}';
  const r = await geminiGenerate({ contents: [{ role: 'user', parts: [{ inlineData: { mimeType: f.mime === 'video/webm' ? 'audio/webm' : f.mime, data: fileBase64(f) } }, { text: prompt }] }],
    generationConfig: { temperature: 0, maxOutputTokens: 4096, responseMimeType: 'application/json' } }, 180000);
  const text = (r.content?.parts || []).map((p) => (typeof p.text === 'string' ? p.text : '')).join('');
  const j = parseJson<{ lang?: string; transcript?: string; english?: string }>(text);
  if (r.error || !j || !(j.transcript || j.english)) { f.error = `could not understand the audio${r.error ? ` (${r.error.split('\n')[0].slice(0, 160)})` : ''}`; saveFileMeta(f); return f; }
  f.lang = String(j.lang || '').slice(0, 30); f.transcript = String(j.transcript || '').slice(0, 8000); f.english = String(j.english || j.transcript || '').slice(0, 8000); delete f.error;
  saveFileMeta(f);
  return f;
}

/** How an attachment reads in the conversation text (every model gets this; images also go in as pictures where the model can see). */
export function fileText(f: ChatFile): string {
  if (f.kind === 'image') return `[screenshot attached: ${f.name}]`;
  if (f.error) return `[voice note ${f.name}: ${f.error}]`;
  if (!f.transcript) return `[voice note ${f.name}: not transcribed yet]`;
  return `[voice note (${f.lang || 'audio'}) - what the person said${f.lang && !/english/i.test(f.lang) ? `, in English: "${f.english}"\n(original: "${f.transcript}")` : `: "${f.english || f.transcript}"`}]`;
}
