/**
 * HINDI / HINGLISH -> English hints for BugHunter's keyword lookups (flows, "is this about runs?").
 * The models themselves understand Hindi; the dashboard's own lookups match English words, so "single product test chalao"
 * or "kal ka run fail kyu hua" would find nothing. withEnglishHints() keeps the text and appends the English words.
 */
const ROMAN: [RegExp, string][] = [
  [/\b(chala(o|do|na|iye|ye)?|chalao|run kar(o|do|na)?|start kar(o|do)?)\b/gi, 'run'],
  [/\b(test kar(o|do|na)?|check kar(o|do|na)?|jaanch(o)?|jaach(o)?|verify kar(o|do)?)\b/gi, 'test check'],
  [/\b(kyu|kyun|kyon|kiu|kaise)\b/gi, 'why'],
  [/\b(fail (hua|ho gaya|hogaya|ho raha|kyu)|nahi chala|nahi chal raha|kaam nahi kar (raha|rahi)|toot gaya|atak gaya|ruk gaya|phas gaya|error aa (raha|gaya))\b/gi, 'failed error stopped'],
  [/\b(kya hua|kya ho gaya|kya hai)\b/gi, 'what happened status'],
  [/\b(kal)\b/gi, 'yesterday'], [/\b(aaj)\b/gi, 'today'], [/\b(abhi)\b/gi, 'now'],
  [/\b(dikha(o|do)|bata(o|do)|dekha(o|do)|show kar(o|do)?)\b/gi, 'show'],
  [/\b(bana(o|do|na|iye)?|create kar(o|do)?)\b/gi, 'create new'],
  [/\b(kharid(o|na|ke)|purchase kar(o|do)?|buy kar(o|do)?)\b/gi, 'buy purchase'],
  [/\b(naya|nayi|naye)\b/gi, 'new'], [/\b(pura|poora|puri|poori)\b/gi, 'full complete'],
  [/\b(sab|saare|sabhi|saari)\b/gi, 'all'], [/\b(pichla|pichhla|last wala|pichli)\b/gi, 'last'],
  [/\b(dheema|dheere|slow chal)\b/gi, 'slow'], [/\b(khul nahi|load nahi)\b/gi, 'not loading'],
  [/\b(save kar(o|do)?)\b/gi, 'save'], [/\b(hata(o|do)|delete kar(o|do)?)\b/gi, 'delete'],
  [/\b(likh(o|do)|test case(s)? bana(o|do))\b/gi, 'write test cases'],
];
const DEVANAGARI: [RegExp, string][] = [
  [/चला(ओ|दो|ना|इए)?/g, 'run'], [/टेस्ट/g, 'test'], [/जांच|जाँच|चेक/g, 'check'], [/क्यों|क्यूं|कैसे/g, 'why'],
  [/फेल|फ़ेल|नहीं चला|काम नहीं|अटक|रुक गया|गड़बड़|गलती|एरर/g, 'failed error'], [/क्या हुआ/g, 'what happened'],
  [/कल/g, 'yesterday'], [/आज/g, 'today'], [/दिखा(ओ|दो)|बता(ओ|दो)/g, 'show'], [/बना(ओ|दो|ना)/g, 'create'],
  [/खरीद/g, 'buy'], [/नया|नई|नए/g, 'new'], [/पूरा|पूरी/g, 'full'], [/सब|सारे|सभी/g, 'all'], [/पिछला|पिछली/g, 'last'],
  [/पेज/g, 'page'], [/प्रोडक्ट/g, 'product'], [/फ़नल|फनल/g, 'funnel'], [/कूपन/g, 'coupon'], [/चेकआउट/g, 'checkout'],
  [/मेंबरशिप|मेम्बरशिप/g, 'membership'], [/कोर्स/g, 'course'], [/एफिलिएट|एफ़िलिएट/g, 'affiliate'], [/बम्प|बंप/g, 'bump'],
  [/धीमा|धीरे/g, 'slow'], [/सेव/g, 'save'], [/रिपोर्ट/g, 'report'], [/सब्सक्रिप्शन/g, 'subscription'], [/पेमेंट/g, 'payment'],
];

/** True when the text has Hindi (Devanagari) or common Hinglish words. */
export function looksHindi(text: string): boolean {
  return /[ऀ-ॿ]/.test(text) || ROMAN.some(([re]) => { re.lastIndex = 0; return re.test(text); });
}
/** The text plus the English words its Hindi / Hinglish parts mean (for keyword lookups only - the model gets the original). */
export function withEnglishHints(text: string): string {
  const add = new Set<string>();
  for (const [re, en] of [...ROMAN, ...DEVANAGARI]) { re.lastIndex = 0; if (re.test(text)) en.split(' ').forEach((w) => add.add(w)); re.lastIndex = 0; }
  return add.size ? `${text} ${[...add].join(' ')}` : text;
}
