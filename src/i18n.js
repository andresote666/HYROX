/* Language support.
   English stays the source text everywhere in the code, so every rule that reads
   exercise names (watch stations, simulation timer, adaptations) keeps working.
   Spanish is applied only where text leaves the code: the screen (a pass over the
   rendered DOM), toasts, spoken cues, the watch workouts and the calendar feed.
   The dictionary maps English → Spanish with numbers as placeholders, and numbers
   are written the Argentine way (1.000 m, 2,5 kg). Anything without an entry stays
   in English and is recorded in `missing` so it can be found and translated. */
import { store } from './store.js';
import { ES as GENERATED } from './i18n/es.js';
import { ES_MANUAL } from './i18n/es-manual.js';
const ES = { ...GENERATED, ...ES_MANUAL };
export const dictionary = ES;

export const LANGS = [{ id: 'en', label: 'English' }, { id: 'es', label: 'Español' }];
export const LANG = store.profile?.lang === 'es' ? 'es' : 'en';
export const locale = (lang = LANG) => (lang === 'es' ? 'es-AR' : 'en-GB');
export const missing = new Set();
const done = new Set(); // translated output: never translated again
export const markDone = s => { if (s) done.add(String(s).trim()); return s; };
if (typeof window !== 'undefined') window.__i18nMissing = missing;

/* Values that vary inside a sentence become placeholders: weekday names, dates
   like "15 Dec", and numbers. "Monday 15 Dec · 4×4 min" → "{0} {1} · {2}×{3} min".
   The code always writes them in English format; Spanish output converts them. */
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const DAYS_ES = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_ES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic'];
const VAR = new RegExp(`\\b(${DAYS.join('|')})\\b|\\b(\\d{1,2} (?:${MONTHS.join('|')}))\\b|(\\d+(?:[.,]\\d+)*)`, 'g');
const NUM = /\d+(?:[.,]\d+)*/g;
export function template(s) {
  const nums = [];
  const key = String(s).replace(VAR, m => { nums.push(m); return `{${nums.length - 1}}`; });
  return { key, nums };
}
/* English number formats → Argentine: 1,000 → 1.000 · 2.5 → 2,5 */
export const esNum = n => (/^\d{1,3}(,\d{3})+$/.test(n) ? n.replace(/,/g, '.') : /^\d+\.\d+$/.test(n) ? n.replace('.', ',') : n);
function esVal(v) {
  const d = DAYS.indexOf(v);
  if (d >= 0) return DAYS_ES[d];
  const m = v.match(/^(\d{1,2}) (\w{3})$/);
  if (m && MONTHS.includes(m[2])) return `${m[1]} ${MONTHS_ES[MONTHS.indexOf(m[2])]}`;
  return esNum(v);
}

function look(core, dict) {
  const { key, nums } = template(core);
  const v = dict[key];
  if (v === undefined) return null;
  return v.replace(/\{(\d+)\}/g, (_, i) => esVal(nums[Number(i)] ?? ''));
}

const SEPS = [' · ', ' — ', ' → '];
function tr(core, dict, depth = 0) {
  const hit = look(core, dict);
  if (hit !== null) return hit;
  // numbers, units and symbols only ("100 m", "2×12.5 m", "-3 h", "2k")
  if (!/[A-Za-z]/.test(core.replace(/(\d)k\b/g, '$1').replace(/\b(?:m|s|h|km|kg|g|cm|min|W|rpm|kcal|ml)\b/g, ''))) return core.replace(NUM, esNum);
  // codes that stay as they are: superset labels (A1, B), zones (Z2)
  if (/^[A-Z]\d{0,2}$/.test(core)) return core;
  // a leading or trailing separator: "· Rowing", "Settings →"
  const lead = core.match(/^([·→—|•]\s*)([\s\S]+)$/);
  if (lead) return lead[1] + tr(lead[2], dict, depth + 1);
  const trail = core.match(/^([\s\S]+?)(\s*[·→—|•:])$/);
  if (trail && depth < 6) { const inner = look(trail[1], dict); if (inner !== null) return inner + trail[2]; }
  if (depth < 6) {
    for (const sep of SEPS) {
      if (core.includes(sep)) return core.split(sep).map(p => tr(p, dict, depth + 1)).join(sep);
    }
    const sentences = core.split(/(?<=[.!?])\s+(?=[A-Z0-9(¿¡"'])/);
    if (sentences.length > 1) return sentences.map(p => tr(p, dict, depth + 1)).join(' ');
    const ci = core.indexOf(': ');
    if (ci > 0) return `${tr(core.slice(0, ci), dict, depth + 1)}: ${tr(core.slice(ci + 2), dict, depth + 1)}`;
    const pi = core.lastIndexOf(' + ');
    if (pi > 0) return `${tr(core.slice(0, pi), dict, depth + 1)} + ${tr(core.slice(pi + 3), dict, depth + 1)}`;
  }
  missing.add(core);
  return core.replace(NUM, esNum);
}

/* Translate one piece of text; surrounding whitespace is kept. */
export function translate(text, lang = LANG) {
  if (lang !== 'es' || text === null || text === undefined) return text;
  const s = String(text);
  const m = s.match(/^(\s*)([\s\S]*?)(\s*)$/);
  if (!m[2]) return s;
  if (done.has(m[2])) return s;
  let out = tr(m[2], ES);
  // a heading or label that starts with a capital keeps it ("Monday 15 Dec" → "Lunes 15 dic")
  if (/^[A-Z]/.test(m[2]) && /^[a-záéíóúñ]/.test(out)) out = out[0].toUpperCase() + out.slice(1);
  done.add(out);
  return m[1] + out + m[3];
}
export const t = translate;

/* Translate every text node and label attribute under `root`.
   Skips user text (inputs, textareas) and anything marked data-i18n="no"
   (paper titles, names coming from the watch). */
const SKIP = 'script,style,textarea,input,[data-i18n="no"]';
export function localizeDom(root) {
  if (LANG !== 'es' || !root || typeof document === 'undefined') return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: n => (n.parentElement?.closest(SKIP) || !n.nodeValue.trim() ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  nodes.forEach(n => { const v = translate(n.nodeValue); if (v !== n.nodeValue) n.nodeValue = v; });
  const els = root.querySelectorAll ? [root, ...root.querySelectorAll('[placeholder],[aria-label],[title]')] : [];
  els.forEach(el => {
    if (!el.getAttribute || el.closest?.('[data-i18n="no"]')) return;
    ['placeholder', 'aria-label', 'title'].forEach(a => {
      const v = el.getAttribute(a);
      if (v) { const tv = translate(v); if (tv !== v) el.setAttribute(a, tv); }
    });
  });
}

/* Text for the watch: translated, without accents (Garmin fonts and the
   intervals.icu step parser stay on plain letters). */
export const plain = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '');
