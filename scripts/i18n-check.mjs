// Spanish coverage check: renders every text the plan, the logic and the data can
// produce (all weeks, bike setups, test results, shin statuses, run lock), the
// watch workouts and the calendar feed, through the Spanish translator, and lists
// anything that is still English.
//   node scripts/i18n-check.mjs   → prints the count; writes scripts/i18n-missing.json
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const mem = { 'hyrox27-state': JSON.stringify({ profile: { lang: 'es' } }) };
globalThis.localStorage = { getItem: k => mem[k] ?? null, setItem: (k, v) => { mem[k] = v; } };

const I = await import(`${root}/src/i18n.js`);
if (I.LANG !== 'es') throw new Error('Spanish mode did not load');
const P = await import(`${root}/src/data/plan.js`);
const { store, dayKey, addDays } = await import(`${root}/src/store.js`);
const { adaptSession, STATUS } = await import(`${root}/src/logic/readiness.js`);
const { personalize, zones } = await import(`${root}/src/logic/personalize.js`);
const { KIND } = await import(`${root}/src/ui/components.js`);
const G = await import(`${root}/src/logic/garmin.js`);

const pieces = html => String(html).split(/<[^>]+>/).filter(x => x.trim());
const show = v => { if (typeof v === 'string') pieces(v).forEach(p => I.translate(p)); };
const FIELDS = ['title', 'purpose', 'duration', 'intensity', 'name', 'dose', 'detail', 'load', 'note', 'cue', 'restCue', 'label', 'original'];
function walk(o, d = 0) {
  if (!o || d > 10) return;
  if (Array.isArray(o)) return o.forEach(x => walk(x, d + 1));
  if (typeof o !== 'object') return;
  for (const [k, v] of Object.entries(o)) {
    if (typeof v === 'string' && (FIELDS.includes(k))) show(v);
    else if (k === 'tags' && Array.isArray(v)) v.forEach(show);
    else if (typeof v === 'object') walk(v, d + 1);
  }
}
// block titles are shown as "name" + tag
const blockBits = b => b.title.split(' · ').forEach(show);

const SETUPS = [
  { watts: false, benchmarks: [] },
  { watts: false, benchmarks: [{ id: 'row2k', date: '2026-12-03', value: 470 }] },
  { watts: true, benchmarks: [] },
  { watts: true, benchmarks: [{ id: 'bike5', date: '2026-12-01', value: 300 }, { id: 'row2k', date: '2026-12-03', value: 470 }] },
];
for (const setup of SETUPS) {
  store.profile.bikeWatts = setup.watts;
  store.benchmarks = setup.benchmarks;
  for (let w = 0; w <= P.TOTAL_WEEKS; w++) {
    for (const day of P.WEEKS[w].days) {
      for (const v of [day, day.variantB, day.noWatts].filter(Boolean)) {
        const s = personalize(P.forEquipment({ ...v, timers: v.timers || [] }));
        walk(s); s.blocks.forEach(blockBits);
        for (const st of ['green', 'yellow', 'red']) for (const opts of [{}, { runLocked: true }]) {
          const a = adaptSession(s, st, 'low', opts);
          walk(personalize(a.session)); a.notes.forEach(show);
        }
      }
    }
  }
}
store.benchmarks = [];
P.PHASES.forEach(p => { show(p.name); show(p.blurb); });
Object.values(KIND).forEach(k => show(k.label));
zones().forEach(z => { show(z.name); show(z.use); });
Object.values(STATUS).forEach(s => Object.values(s).forEach(show));

// every morning check-in combination: status, readiness and reasons
const { scoreCheckin } = await import(`${root}/src/logic/readiness.js`);
for (const morning of [0, 2, 3, 5, 7]) for (const palpation of [0, 3, 5]) for (const hop of [0, 3, 5]) for (const focal of [false, true])
  for (const hopFail of [false, true]) for (const runPain of [null, 2, 4]) for (const settled of [true, false]) for (const sleep of [1, 3]) for (const energy of [1, 3]) {
    const r = scoreCheckin({ morning, palpation, hop, focal, hopFail, runPain, settled, sleep, energy });
    Object.values(r).forEach(v => { if (typeof v === 'string') show(v); });
    (r.reasons || []).forEach(show);
  }

// watch workouts for every day of the plan
for (let w = 0; w <= P.TOTAL_WEEKS; w++) for (let d = 0; d < 7; d++) G.workoutsFor(dayKey(addDays(P.weekStart(w), d)));

// calendar feed in Spanish
const cal = (await import(`${root}/api/calendar.js`)).default;
cal({ query: { time: '07:00', lang: 'es' }, headers: { host: 'x' } }, { setHeader() {}, status() { return this; }, send() {} });

const list = [...I.missing].sort();
writeFileSync(join(root, 'scripts', 'i18n-missing.json'), JSON.stringify(list.map(s => ({ key: I.template(s).key, example: s })), null, 1));
console.log(list.length ? `${list.length} texts still English → scripts/i18n-missing.json` : 'SPANISH COVERAGE COMPLETE (plan, logic, watch, calendar)');
