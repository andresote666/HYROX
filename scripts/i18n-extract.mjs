// Collects every English text the app can show, as dictionary keys (numbers → {0}, {1}…).
//   node scripts/i18n-extract.mjs            → scripts/i18n-strings.json (all keys, with source)
//   node scripts/i18n-extract.mjs --missing  → only keys not yet in src/i18n/es.js
// Sources: the plan run for every week, equipment variant and shin status; every
// data module; fixed text in the UI code. The browser pass (window.__i18nMissing)
// catches the few sentences built at runtime.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const mem = {};
globalThis.localStorage = { getItem: k => mem[k] ?? null, setItem: (k, v) => { mem[k] = v; } };

const { template } = await import(`${root}/src/i18n.js`);
const { ES } = await import(`${root}/src/i18n/es.js`);
const P = await import(`${root}/src/data/plan.js`);
const { store } = await import(`${root}/src/store.js`);
const { adaptSession, STATUS } = await import(`${root}/src/logic/readiness.js`);
const { KIND } = await import(`${root}/src/ui/components.js`);
const { personalize, zones } = await import(`${root}/src/logic/personalize.js`);

const out = new Map(); // key → { sample, src }
const strip = html => String(html).split(/<[^>]+>/).map(x => x.trim()).filter(Boolean);
function add(text, src, code = false) {
  if (text === null || text === undefined) return;
  for (const frag of strip(text)) {
    for (const piece of frag.split(' · ')) {
      const s = piece.trim();
      if (!/[A-Za-z]/.test(s)) continue;
      if (!code && !/[A-Za-z]{2}/.test(s.replace(/\b(?:k|m|s|h|km|kg|g|cm|min|W|rpm|kcal|ml)\b/g, ''))) continue; // numbers + units only
      if (code && /\n|=>| = |\bconst\b|\bfunction\b|\(\)|\.js\b|', '|svg\(|\.replace\(|\|\||&&|\?\.|String\(|\bawait\b|\breturn\b|\bnull\b|\bundefined\b/.test(s)) continue; // code, not text
      if (code && /^https?:|^\/|^[a-z0-9_-]+$/.test(s) && !/\s/.test(s) && s.length < 25 && !/^[A-Z]/.test(s)) continue; // ids, slugs
      const { key } = template(s);
      if (!out.has(key)) out.set(key, { sample: s, src });
    }
  }
}
const TEXT_KEYS = new Set(['title', 'purpose', 'duration', 'intensity', 'name', 'dose', 'detail', 'load', 'note', 'cue', 'restCue', 'label', 'original', 'speak',
  'blurb', 'kicker', 'why', 'how', 'train', 'rule', 'spec', 'goal', 'summary', 'unitLabel', 'weeks', 'group', 'when', 'time', 'short', 'text', 'tip', 'desc', 'description', 'headline', 'body', 'msg', 'q', 'a', 'sources', 'city', 'country', 'venue']);
function walk(o, src, depth = 0) {
  if (depth > 12 || o === null || o === undefined) return;
  if (typeof o === 'string') { add(o, src); return; }
  if (Array.isArray(o)) { o.forEach(x => walk(x, src, depth + 1)); return; }
  if (typeof o === 'object') {
    for (const [k, v] of Object.entries(o)) {
      if (typeof v === 'string') { if (TEXT_KEYS.has(k) || k === 'do' || k === 'cues' || k === 'rows') add(v, `${src}.${k}`); }
      else walk(v, `${src}.${k}`, depth + 1);
    }
  }
}

// 1. The plan: every week, both bike setups, with and without test results (they
//    change the personal text filled into {vo2w}, {rowthr}…), variant B, every shin status
const blockParts = b => { const parts = b.title.split(' · '); return parts; };
const SETUPS = [
  { watts: false, benchmarks: [] },
  { watts: false, benchmarks: [{ id: 'row2k', date: '2026-12-03', value: 470 }] },
  { watts: true, benchmarks: [] },
  { watts: true, benchmarks: [{ id: 'bike5', date: '2026-12-01', value: 300 }, { id: 'row2k', date: '2026-12-03', value: 470 }] },
];
for (const setup of SETUPS) {
  store.profile.bikeWatts = setup.watts;
  store.benchmarks = setup.benchmarks;
  const watts = setup.watts;
  for (let w = 0; w <= P.TOTAL_WEEKS; w++) {
    for (const day of P.WEEKS[w].days) {
      const variants = [day, day.variantB, day.noWatts].filter(Boolean).map(v => personalize(P.forEquipment({ ...v, timers: v.timers || [] })));
      for (const s of variants) {
        walk(s, `plan.w${w}`);
        s.blocks.forEach(b => blockParts(b).forEach(p => add(p, `plan.w${w}.block`)));
        for (const st of ['green', 'yellow', 'red']) {
          for (const opts of [{}, { runLocked: true }]) {
            const a = adaptSession(s, st, 'low', opts);
            a.session = personalize(a.session);
            walk(a.session, `adapt.${st}`);
            a.notes.forEach(n => add(n, `adapt.${st}.note`));
          }
        }
      }
    }
  }
}
store.benchmarks = [];
P.PHASES.forEach(p => { add(p.name, 'phase'); add(p.blurb, 'phase'); });
walk(zones(), 'zones');
Object.values(KIND).forEach(k => add(k.label, 'kind'));
['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].forEach(d => add(d, 'dow'));
walk(STATUS, 'status');

// 2. Data modules: every exported object
for (const f of ['guide', 'benchmarks', 'meals', 'races', 'results', 'library']) {
  const mod = await import(`${root}/src/data/${f}.js`);
  for (const [name, v] of Object.entries(mod)) {
    if (typeof v === 'function') continue;
    if (f === 'library' && /REF|SOURCE|LINK/i.test(name)) continue; // paper titles stay English
    walk(v, `data.${f}.${name}`);
  }
}

// 3. Fixed text in UI and logic code: text between tags, and quoted sentences
const files = [...['views', 'ui', 'logic'].flatMap(d => readdirSync(join(root, 'src', d)).filter(f => f.endsWith('.js')).map(f => join('src', d, f))), 'src/main.js', 'src/actions.js', 'api/calendar.js'];
for (const f of files) {
  const code = readFileSync(join(root, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  // text nodes in template literals: >text< (expressions become a marker and split the text)
  for (const m of code.matchAll(/>([^<>`]*?)</g)) {
    m[1].split(/\$\{[^}]*\}/).forEach(seg => { const s = seg.replace(/[{}]/g, '').trim(); if (/[A-Za-z]{3}/.test(s) && /\s|^[A-Z]/.test(s)) add(s, f, true); });
  }
  // quoted strings that read like prose: capital letter or contain a space and a lowercase word
  for (const m of code.matchAll(/(['"])((?:\\.|(?!\1).){3,}?)\1/g)) {
    const s = m[2].replace(/\\'/g, "'");
    if (/^[a-z0-9_.:/#\-[\]=()]+$/i.test(s) && !/\s/.test(s) && !/^[A-Z][a-z]+$/.test(s)) continue; // code-ish
    if (/[<>{}$=;]|^\.|^#|px|rgba|var\(|data-|aria-|class|\.js$|\\n/.test(s)) continue;
    if (/^[A-Z][a-z]/.test(s) || /\s[a-z]+\s/.test(s)) add(s, f, true);
  }
  for (const m of code.matchAll(/(?:aria-label|placeholder|title)="([^"$]+)"/g)) add(m[1], f, true);
  for (const m of code.matchAll(/`([^`$<>]{4,})`/g)) if (/^[A-Z]/.test(m[1]) && /\s/.test(m[1])) add(m[1], f, true);
}

const all = [...out.entries()].map(([key, v]) => ({ key, ...v }));
const todo = all.filter(x => ES[x.key] === undefined);
const onlyMissing = process.argv.includes('--missing');
const list = onlyMissing ? todo : all;
writeFileSync(join(root, 'scripts', onlyMissing ? 'i18n-missing.json' : 'i18n-strings.json'), JSON.stringify(list, null, 1));
console.log(`${all.length} keys, ${todo.length} without Spanish → scripts/${onlyMissing ? 'i18n-missing.json' : 'i18n-strings.json'}`);
const bySrc = {};
list.forEach(x => { const k = x.src.split('.')[0].replace(/^src\//, '').split('/')[0]; bySrc[k] = (bySrc[k] || 0) + 1; });
console.log(bySrc);
