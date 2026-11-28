/**
 * Prompts for AI tools (AI Site Builder, Flexi Genie, AI Marketing Agent...).
 * Uses Ollama (running on this PC) to write a fresh prompt each run; when Ollama isn't running,
 * builds a random prompt from templates. Every run gets a different, realistic prompt.
 *
 *   const prompt = await aiPrompt('sales-page');                // Ollama, or a random template
 *   const prompt = await aiPrompt('website', { topic: 'yoga' }); // steer it
 *   AI_PROMPTS=random   -> never use Ollama        OLLAMA_MODEL=qwen2.5:7b -> choose the model
 */
export type PromptKind = 'website' | 'sales-page' | 'webinar-page' | 'landing-page' | 'optin-page' | 'genie' | 'marketing-profile' | 'ad-copy';

const NICHES = ['fitness coaching', 'yoga for beginners', 'personal finance', 'digital marketing', 'AI productivity', 'photography', 'home baking',
  'language learning', 'real estate investing', 'mindfulness and meditation', 'online tutoring', 'freelance design', 'e-commerce for beginners',
  'healthy meal prep', 'career coaching', 'dog training', 'skincare', 'guitar lessons', 'public speaking', 'travel planning'];
const AUDIENCES = ['busy professionals', 'college students', 'new parents', 'small business owners', 'retirees', 'freelancers', 'beginners', 'working moms', 'creators', 'coaches'];
const OFFERS = ['an online course', 'a 6-week coaching program', 'a membership community', 'an ebook', 'a live workshop', 'a template pack', 'a 1-on-1 consultation', 'a mobile app'];
const STYLES = ['modern and minimal', 'bold and energetic', 'premium and elegant', 'warm and friendly', 'clean and professional', 'playful and colourful'];
const SECTIONS: Record<PromptKind, string[]> = {
  'website': ['a hero section with a strong headline', 'about section', 'services', 'testimonials', 'pricing', 'FAQ', 'contact / final CTA'],
  'sales-page': ['a powerful hero headline', 'pain points', 'what they will get', 'key benefits', 'bonuses', 'testimonials', 'pricing', 'guarantee', 'FAQ', 'a strong Buy Now CTA'],
  'webinar-page': ['webinar title and date', 'speaker introduction', 'what you will learn', 'who it is for', 'registration form', 'testimonials', 'a Reserve My Seat CTA'],
  'landing-page': ['hero with CTA', 'benefits', 'how it works', 'social proof', 'FAQ', 'final CTA'],
  'optin-page': ['a headline promising a free resource', 'three bullet benefits', 'a short opt-in form (name, email)', 'a privacy note', 'a Get Instant Access button'],
  'genie': ['hero section', 'benefits', 'testimonials', 'pricing', 'FAQ', 'final CTA'],
  'marketing-profile': ['niche', 'target audience', 'product', 'main pain point'],
  'ad-copy': ['hook', 'benefit', 'proof', 'call to action'],
};
const pick = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)];
const shuffle = <T>(a: T[]) => a.map((x) => [Math.random(), x] as const).sort((p, q) => p[0] - q[0]).map((p) => p[1]);

/** A random but realistic prompt (no AI needed). */
export function randomPrompt(kind: PromptKind, topic?: string): string {
  const niche = topic || pick(NICHES), who = pick(AUDIENCES), offer = pick(OFFERS), style = pick(STYLES);
  const secs = shuffle(SECTIONS[kind]).slice(0, Math.min(SECTIONS[kind].length, 5 + Math.floor(Math.random() * 3)));
  const label = { 'website': 'website', 'sales-page': 'high-converting sales page', 'webinar-page': 'webinar registration page', 'landing-page': 'landing page',
    'optin-page': 'email opt-in page', 'genie': 'landing page', 'marketing-profile': 'customer profile', 'ad-copy': 'Facebook ad' }[kind];
  if (kind === 'marketing-profile') return `Niche: ${niche}. Audience: ${who}. Product: ${offer} about ${niche}. Pain point: ${who} struggle to find time and a clear plan for ${niche}.`;
  if (kind === 'ad-copy') return `Write a short ${style} Facebook ad for ${offer} about ${niche} for ${who}: a hook, one benefit, one line of proof and a call to action.`;
  return `Create a ${style} ${label} for ${offer} about ${niche}, aimed at ${who}. Include ${secs.slice(0, -1).join(', ')} and ${secs[secs.length - 1]}. Use a ${style} design with smooth animations.`;
}

/** Ollama writes the prompt (falls back to randomPrompt when Ollama isn't running or is slow). */
export async function aiPrompt(kind: PromptKind, opts: { topic?: string; timeoutMs?: number } = {}): Promise<string> {
  const fallback = randomPrompt(kind, opts.topic);
  if (process.env.AI_PROMPTS === 'random') { console.log(`[PROMPT] random (${kind}): ${fallback}`); return fallback; }
  const base = process.env.OLLAMA_URL || 'http://127.0.0.1:11434';
  const signal = (ms: number) => { const c = new AbortController(); setTimeout(() => c.abort(), ms); return c.signal; };
  try {
    const tags = await (await fetch(`${base}/api/tags`, { signal: signal(2500) })).json();
    const models: string[] = (tags.models || []).map((m: any) => m.name);
    if (!models.length) throw new Error('no model');
    const model = process.env.OLLAMA_MODEL || models.find((m) => /qwen2\.5/.test(m)) || models[0];
    const ask = `Write ONE prompt that a marketer would type into an AI page builder to create a ${kind.replace('-', ' ')}.
Topic idea (you may change it): ${fallback}
Rules: 40-90 words, one paragraph, no quotes, no lists, no explanations - only the prompt itself.`;
    const r = await (await fetch(`${base}/api/generate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: signal(opts.timeoutMs || 60000),
      body: JSON.stringify({ model, prompt: ask, stream: false, options: { temperature: 0.9 } }) })).json();
    const text = String(r.response || '').replace(/^["'\s]+|["'\s]+$/g, '').replace(/\s+/g, ' ').trim();
    if (text.length < 30) throw new Error('too short');
    console.log(`[PROMPT] Ollama (${model}, ${kind}): ${text}`);
    return text;
  } catch {
    console.log(`[PROMPT] random (${kind}, Ollama not available): ${fallback}`);
    return fallback;
  }
}

/**
 * The prompt for a script: your FIXED prompt by default; a fresh one only when chosen
 * (dashboard Settings -> AI prompts, or AI_PROMPTS=random / AI_PROMPTS=ollama).
 */
export async function promptOr(kind: PromptKind, fixed: string): Promise<string> {
  const mode = (process.env.AI_PROMPTS || 'fixed').toLowerCase();
  if (mode !== 'random' && mode !== 'ollama') return fixed;
  return aiPrompt(kind);
}

/**
 * A course idea for "Create Using AI": a short topic + notes / an outline to paste as the source.
 * Ollama writes the notes when it is running, else a ready-made outline. AI_PROMPTS=random -> never Ollama.
 */
export async function courseIdea(opts: { timeoutMs?: number } = {}): Promise<{ topic: string; notes: string }> {
  const niche = pick(NICHES), who = pick(AUDIENCES);
  const topic = `${niche[0].toUpperCase()}${niche.slice(1)} for ${who}`;
  const fallback = `Course outline: ${topic}.\n1. Getting started - what ${niche} is and why it matters for ${who}.\n2. The core skills, step by step, with one simple exercise each.\n3. Common mistakes and how to avoid them.\n4. Building a weekly routine that fits a busy schedule.\n5. Next steps and resources to keep improving.`;
  if (process.env.AI_PROMPTS === 'random') { console.log(`[COURSE IDEA] random: ${topic}`); return { topic, notes: fallback }; }
  const base = process.env.OLLAMA_URL || 'http://127.0.0.1:11434';
  const signal = (ms: number) => { const c = new AbortController(); setTimeout(() => c.abort(), ms); return c.signal; };
  try {
    const tags = await (await fetch(`${base}/api/tags`, { signal: signal(2500) })).json();
    const models: string[] = (tags.models || []).map((m: any) => m.name);
    if (!models.length) throw new Error('no model');
    const model = process.env.OLLAMA_MODEL || models.find((m) => /qwen2\.5/.test(m)) || models[0];
    const ask = `Write short notes (an outline of 4-6 numbered points, 80-150 words) for an online course called "${topic}". Plain text only, no introduction.`;
    const r = await (await fetch(`${base}/api/generate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: signal(opts.timeoutMs || 60000),
      body: JSON.stringify({ model, prompt: ask, stream: false, options: { temperature: 0.8 } }) })).json();
    const notes = String(r.response || '').trim().slice(0, 1500);
    if (notes.length < 60) throw new Error('too short');
    console.log(`[COURSE IDEA] Ollama (${model}): ${topic}`);
    return { topic, notes };
  } catch {
    console.log(`[COURSE IDEA] ready-made outline (Ollama not available): ${topic}`);
    return { topic, notes: fallback };
  }
}

export interface QuizQuestion { q: string; choices: string[] }

/** Ready-made questions when Ollama is not running (a different mix every run). */
const QUESTION_BANK: QuizQuestion[] = [
  { q: 'What does HTML stand for?', choices: ['HyperText Markup Language', 'High Tech Modern Language', 'Home Tool Markup Language'] },
  { q: 'Which tag creates a link in HTML?', choices: ['<a>', '<link>', '<href>'] },
  { q: 'What is the main goal of a sales page?', choices: ['Turn visitors into buyers', 'Collect feedback', 'Show company news'] },
  { q: 'What is an order bump?', choices: ['An extra offer ticked at checkout', 'A refund request', 'A shipping fee'] },
  { q: 'Which metric shows the share of visitors who buy?', choices: ['Conversion rate', 'Bounce rate', 'Page views'] },
  { q: 'What is a lead magnet?', choices: ['A free resource given for an email address', 'A paid advert', 'A discount code'] },
  { q: 'What does a drip schedule do in a course?', choices: ['Releases lessons over time', 'Deletes old lessons', 'Sends refunds'] },
  { q: 'Which payment type charges every month?', choices: ['Subscription', 'One-time payment', 'Free access'] },
  { q: 'What is an upsell?', choices: ['A higher-value offer after the first purchase', 'A lower price', 'A survey'] },
  { q: 'Why add testimonials to a page?', choices: ['To build trust', 'To slow the page down', 'To hide the price'] },
  { q: 'What does CTA stand for?', choices: ['Call to action', 'Click to advance', 'Customer tracking area'] },
  { q: 'Which is a good subject for a welcome email?', choices: ['Welcome! Here is how to start', 'Invoice #4432', 'Unsubscribe'] },
];

/**
 * Quiz / mock-test questions about `topic`: Ollama writes them (JSON), else a random mix from the bank above.
 * AI_PROMPTS=random -> never use Ollama.
 */
export async function quizQuestions(topic: string, count = 3, opts: { timeoutMs?: number } = {}): Promise<QuizQuestion[]> {
  const fallback = shuffle(QUESTION_BANK).slice(0, count);
  if (process.env.AI_PROMPTS === 'random') { console.log(`[QUIZ] random questions (${count})`); return fallback; }
  const base = process.env.OLLAMA_URL || 'http://127.0.0.1:11434';
  const signal = (ms: number) => { const c = new AbortController(); setTimeout(() => c.abort(), ms); return c.signal; };
  try {
    const tags = await (await fetch(`${base}/api/tags`, { signal: signal(2500) })).json();
    const models: string[] = (tags.models || []).map((m: any) => m.name);
    if (!models.length) throw new Error('no model');
    const model = process.env.OLLAMA_MODEL || models.find((m) => /qwen2\.5/.test(m)) || models[0];
    const ask = `Write ${count} multiple-choice quiz questions for an online course about "${topic}".
Return ONLY JSON: [{"q":"question?","choices":["correct answer","wrong answer","wrong answer"]}]. The FIRST choice is the correct one. Short questions, 2-4 choices each, under 90 characters.`;
    const r = await (await fetch(`${base}/api/generate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: signal(opts.timeoutMs || 60000),
      body: JSON.stringify({ model, prompt: ask, stream: false, format: 'json', options: { temperature: 0.8 } }) })).json();
    let parsed: any = JSON.parse(String(r.response || '[]'));
    if (!Array.isArray(parsed)) parsed = parsed.questions || Object.values(parsed).find(Array.isArray) || [];
    const qs: QuizQuestion[] = parsed
      .map((x: any) => ({ q: String(x.q || x.question || '').trim().slice(0, 150), choices: (x.choices || x.options || []).map((c: any) => String(c).trim().slice(0, 100)).filter(Boolean).slice(0, 4) }))
      .filter((x: QuizQuestion) => x.q.length > 5 && x.choices.length >= 2)
      .slice(0, count);
    if (!qs.length) throw new Error('no usable questions');
    console.log(`[QUIZ] Ollama (${model}) wrote ${qs.length} question(s) about "${topic}"`);
    return qs;
  } catch {
    console.log(`[QUIZ] random questions (${count}) - Ollama not available`);
    return fallback;
  }
}
