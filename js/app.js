/* MySpeckTrainer — Kettlebells · Cardio · Walks
   30 minutes a day at home. Vanilla JS PWA. All state lives in localStorage. */

const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const DOW = ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];
const DOW1 = ["M","T","W","T","F","S","S"];
const KINDS = ["squat","press","hinge","pull","easy","intervals"];
const LIFT_KINDS = ["squat","press","hinge","pull"];
const CARDIO_KINDS = ["easy","intervals"];
const MS_PER_DAY = 24*60*60*1000;

const fmt = d => `${MONTHS[d.getMonth()]} ${d.getDate()}`;
const fmtLong = d => `${DOW[(d.getDay()+6)%7]}, ${MONTHS[d.getMonth()]} ${d.getDate()}`;
const addDays = (d, n) => { const r = new Date(d); r.setDate(r.getDate() + n); return r; };
const iso = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
// Whole days between two local midnights. Rounding (not flooring) keeps DST's 23- and 25-hour days from shifting the count.
const daysBetween = (a, b) => Math.round((b - a) / MS_PER_DAY);
const parseISO = s => { const [y,m,d] = s.split('-').map(Number); return new Date(y, m-1, d); };
function mondayOf(d) { const r = new Date(d.getFullYear(), d.getMonth(), d.getDate()); const dow = (r.getDay()+6)%7; r.setDate(r.getDate()-dow); return r; }

let P, WEEKS, store, state, today, todayWeekIdx, todayDowIdx;

/* ---------------- Storage ---------------- */
const STORE_KEY = "speck_kb_v1";
// Usual week: Mon Squat, Tue Press, Wed Easy, Thu Hinge, Fri Pull, Sat Intervals, Sun rest.
const DEFAULT_DAYS = { squat:0, press:1, easy:2, hinge:3, pull:4, intervals:5 };
const NEW_YEAR_START = "2027-01-04";
function defaultStart() { const now = iso(mondayOf(new Date())); return now < NEW_YEAR_START ? NEW_YEAR_START : now; }
function defaultSettings() {
  return { days:Object.assign({}, DEFAULT_DAYS), bells:[], startDate: defaultStart(), units:"lb", cycle:1, theme:"system" };
}
function loadStore() {
  let s = null;
  try { s = JSON.parse(localStorage.getItem(STORE_KEY)); } catch { s = null; }
  if(!s || typeof s !== 'object') s = {};
  s.settings = Object.assign(defaultSettings(), s.settings || {});
  const days = s.settings.days && typeof s.settings.days==='object' ? s.settings.days : {};
  s.settings.days = {};
  KINDS.forEach(k => { const v = days[k]; s.settings.days[k] = (v==null || (Number.isInteger(v) && v>=0 && v<=6)) ? (v===undefined ? DEFAULT_DAYS[k] : v) : DEFAULT_DAYS[k]; });
  if(!Array.isArray(s.settings.bells)) s.settings.bells = [];
  s.settings.bells = [...new Set(s.settings.bells.map(Number).filter(n=>n>0))].sort((a,b)=>a-b);
  if(!s.sessions) s.sessions = {};
  if(!s.weeks) s.weeks = {};
  if(!s.walks) s.walks = {};
  return s;
}
function saveRaw() { try { localStorage.setItem(STORE_KEY, JSON.stringify(store)); } catch {} }
function saveStore() { saveRaw(); scheduleReminderSync(); }
function applyTheme() { const t = store.settings.theme; if(t==='dark'||t==='light') document.documentElement.setAttribute('data-theme', t); else document.documentElement.removeAttribute('data-theme'); }

const sessionKey = (cycle, week, kind, dow) => kind==='rest' ? `c${cycle}-w${week}-rest-${dow}` : `c${cycle}-w${week}-${kind}`;
function getSession(key) { return store.sessions[key] || null; }
function touchSession(key) { if(!store.sessions[key]) store.sessions[key] = {}; return store.sessions[key]; }
function setDone(key, v) { const s = touchSession(key); s.done = v; s.doneAt = v ? iso(new Date()) : undefined; saveStore(); }
function setNote(key, v) { const s = touchSession(key); s.note = v; saveStore(); }
function setChoice(key, v) { const s = touchSession(key); s.choice = v; saveStore(); }
function setSetField(key, exId, idx, field, val) {
  const s = touchSession(key);
  if(!s.sets) s.sets = {};
  if(!s.sets[exId]) s.sets[exId] = [];
  if(!s.sets[exId][idx]) s.sets[exId][idx] = {};
  const n = val === '' ? null : Number(val);
  s.sets[exId][idx][field] = (n===null || Number.isNaN(n)) ? null : n;
  saveStore();
}
function walksOn(dateIso) { return store.walks[dateIso] || 0; }
function addWalk(dateIso, delta) { const n = Math.max(0, walksOn(dateIso) + delta); if(n) store.walks[dateIso] = n; else delete store.walks[dateIso]; saveStore(); }
function walksInWeek(w) { let n = 0; for(let d=0; d<7; d++) n += walksOn(iso(addDays(weekStart(w), d))); return n; }
function setSwap(key, slot, v) { const s = touchSession(key); if(!s.swaps) s.swaps = {}; if(v) s.swaps[slot] = true; else delete s.swaps[slot]; saveStore(); }

/* ---------------- Backup ----------------
   A web app cannot write to iCloud itself. The share sheet's Save to Files can, and the
   file picker can read it back. Reminders stay out: their id belongs to one phone. */
const BACKUP_APP = 'MySpeckTrainer';
const finishedIn = st => Object.values(st.sessions).filter(x => x && x.done).length;
function backupFile() {
  const settings = Object.assign({}, store.settings); delete settings.reminders;
  const body = JSON.stringify({ app:BACKUP_APP, version:1, savedAt:new Date().toISOString(), data:{ settings, sessions:store.sessions, weeks:store.weeks, walks:store.walks } }, null, 1);
  return new File([body], `Speck Trainer ${iso(new Date())}.json`, { type:'application/json' });
}
async function backUp() {
  const file = backupFile();
  let how = 'shared';
  if(navigator.canShare && navigator.canShare({ files:[file] })) {
    try { await navigator.share({ files:[file] }); }
    catch(e) { if(e.name === 'AbortError') return; how = 'saved'; }
  } else how = 'saved';
  if(how === 'saved') {
    const url = URL.createObjectURL(file), a = h('a',{href:url,download:file.name});
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  store.backup = { at:iso(new Date()), done:finishedIn(store) }; saveRaw();
  state.dataMsg = { ok:true, text: how === 'saved' ? 'Saved. Look in your Downloads folder.' : 'Backup made.' };
  render();
}
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
// Read a backup, keeping only what this app writes. Throws a sentence the owner can act on.
function parseBackup(text) {
  let b; try { b = JSON.parse(text); } catch { throw new Error('That file isn’t a Speck Trainer backup.'); }
  if(!isObj(b) || b.app !== BACKUP_APP || !isObj(b.data) || !isObj(b.data.sessions)) throw new Error('That file isn’t a Speck Trainer backup.');
  if(b.version !== 1) throw new Error('This backup is from a newer version. Close and reopen the app, then try again.');
  const d = b.data, st = isObj(d.settings) ? d.settings : {}, out = { settings:{}, sessions:{}, weeks:{}, walks:{} };
  const num = v => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;
  const day = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(parseISO(v).getTime()) ? v : null;
  if(isObj(st.days)) out.settings.days = st.days;
  if(Array.isArray(st.bells)) out.settings.bells = st.bells;
  if(day(st.startDate)) out.settings.startDate = iso(mondayOf(parseISO(st.startDate)));
  if(st.units === 'lb' || st.units === 'kg') out.settings.units = st.units;
  if(['system','light','dark'].includes(st.theme)) out.settings.theme = st.theme;
  if(Number.isInteger(st.cycle) && st.cycle > 0) out.settings.cycle = st.cycle;
  if(typeof st.bellSet === 'string' || typeof st.bellSet === 'number') out.settings.bellSet = st.bellSet;
  Object.entries(d.sessions).forEach(([k, v]) => {
    if(!/^c\d+-w\d+-[a-z]+(-\d)?$/.test(k) || !isObj(v)) return;
    const x = {};
    if(typeof v.done === 'boolean') x.done = v.done;
    if(day(v.doneAt)) x.doneAt = v.doneAt;
    if(typeof v.note === 'string') x.note = v.note;
    if(typeof v.choice === 'string') x.choice = v.choice;
    if(v.coreDone) x.coreDone = true;
    if(isObj(v.swaps)) { x.swaps = {}; Object.keys(v.swaps).forEach(n => { if(v.swaps[n] === true) x.swaps[n] = true; }); }
    if(isObj(v.sets)) { x.sets = {}; Object.entries(v.sets).forEach(([id, a]) => { if(Array.isArray(a)) x.sets[id] = a.slice(0, 10).map(e => isObj(e) ? { w:num(e.w), r:num(e.r), done:!!e.done } : {}); }); }
    out.sessions[k] = x;
  });
  if(isObj(d.weeks)) Object.entries(d.weeks).forEach(([k, v]) => { if(!isObj(v)) return; const w = {}; KINDS.forEach(n => { if(v[n] === null || v[n] === 'skip' || (Number.isInteger(v[n]) && v[n] >= 0 && v[n] <= 6)) w[n] = v[n]; }); out.weeks[k] = w; });
  if(isObj(d.walks)) Object.entries(d.walks).forEach(([k, v]) => { if(day(k) && num(v)) out.walks[k] = Math.floor(v); });
  const at = new Date(b.savedAt);
  return { data:out, at: Number.isNaN(at.getTime()) ? null : at, done:finishedIn(out) };
}
function useStore(json) { localStorage.setItem(STORE_KEY, json); store = loadStore(); saveStore(); applyTheme(); computeToday(); state.bellSet = null; state.week = Math.min(Math.max(todayWeekIdx, 0), WEEKS-1); }
function restoreBackup(b) {
  const before = JSON.stringify(store), next = b.data;
  if(store.settings.reminders) next.settings.reminders = store.settings.reminders;
  if(b.at) next.backup = { at:iso(b.at), done:b.done };
  state.restore = null;
  try { useStore(JSON.stringify(next)); state.undoRestore = before; state.dataMsg = { ok:true, text:`Restored ${plural(b.done, 'session')}.` }; }
  catch { state.dataMsg = { text:'Couldn’t save the restored data. Nothing was changed.' }; }
  render();
}
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

/* ---------------- Program helpers ---------------- */
const getBlock = w => P.blocks.find(b => b.weeks.includes(w)) || P.blocks[P.blocks.length-1];
const blockIndex = w => Math.max(0, P.blocks.indexOf(getBlock(w)));
const setsFor = w => { const b = getBlock(w); return b.sets[w - b.weeks[0]] ?? b.sets[b.sets.length-1]; };
const repsFor = (ex, w) => ex.reps || getBlock(w).reps;
// Is the last set of the week a max set (as many good reps as possible)?
const amrapFor = w => { const b = getBlock(w), a = b.amrap || []; return !!(a[w - b.weeks[0]] ?? a[a.length-1]); };
const setsLabel = (w, reps) => { const n = setsFor(w), r = reps || getBlock(w).reps; return amrapFor(w) ? `${n-1} × ${r} + max` : `${n} × ${r}`; };
const hasCore = kind => !!P.days[kind].core;
const repRange = r => { const [lo, hi] = String(r).split('-').map(Number); return { lo, hi: hi||lo }; };
const restSeconds = w => parseInt(getBlock(w).rest) || 60;
const startDate = () => parseISO(store.settings.startDate);
const weekStart = w => addDays(startDate(), (w-1)*7);
const unitStep = () => store.settings.units==='kg' ? P.progression.stepKg : P.progression.stepLb;
// The next bell up from `w`: the lightest owned bell heavier than w, else a default step (or null if you own bells but none are heavier).
function nextBell(w) {
  const bells = store.settings.bells;
  if(!bells.length) return w + unitStep();
  const up = bells.find(b => b > w);
  return up ?? null;
}
function prevBell(w) {
  const bells = store.settings.bells;
  if(!bells.length) return Math.max(0, w - unitStep());
  const down = [...bells].reverse().find(b => b < w);
  return down ?? null;
}
const isLiftKind = k => LIFT_KINDS.includes(k);
const isCardioKind = k => CARDIO_KINDS.includes(k);
const toneOf = kind => P.days[kind].tone;
const col = tone => `var(--tone-${tone})`;       // dots, rings, figures
const ink = tone => `var(--ink-${tone})`;         // coloured text
const fill = tone => `var(--fill-${tone})`;       // behind white text
const tint = (tone, pct) => `color-mix(in srgb, var(--tone-${tone}) ${pct}%, transparent)`;

/* ---------------- Week plans (which session lands on which day) ----------------
   plan[kind] = day index 0-6, 'skip', or null (not on a day this week) */
const weekKey = w => `c${store.settings.cycle}-w${w}`;
function defaultPlan() {
  const plan = {}, used = new Set();
  KINDS.forEach(k => { const d = store.settings.days[k]; if(d!=null && !used.has(d)) { plan[k] = d; used.add(d); } else plan[k] = null; });
  return plan;
}
function weekPlan(w) { const o = store.weeks[weekKey(w)]; return o ? Object.assign(defaultPlan(), o) : defaultPlan(); }
function isWeekEdited(w) { return !!store.weeks[weekKey(w)]; }
function setPlan(w, patch) { store.weeks[weekKey(w)] = Object.assign({}, weekPlan(w), patch); saveStore(); }
function assignDay(w, dow, kind) {
  const plan = weekPlan(w), patch = {};
  KINDS.forEach(k => { if(plan[k]===dow) patch[k] = null; });
  if(kind && kind!=='rest') patch[kind] = dow;
  setPlan(w, patch);
}
function skipKind(w, kind, v) { setPlan(w, { [kind]: v ? 'skip' : null }); }
function resetWeek(w) { delete store.weeks[weekKey(w)]; saveStore(); }

function buildWeek(w) {
  const plan = weekPlan(w), ws = weekStart(w), cycle = store.settings.cycle;
  const days = [];
  for(let d=0; d<7; d++) {
    const kind = KINDS.find(k => plan[k]===d) || 'rest';
    days.push({ dow:d, dowName:DOW[d], dateObj:addDays(ws,d), date:fmt(addDays(ws,d)), kind, key:sessionKey(cycle,w,kind,d), def:P.days[kind] });
  }
  return { week:w, block:getBlock(w), startDate:fmt(ws), endDate:fmt(addDays(ws,6)), days, plan,
    unscheduled: KINDS.filter(k => plan[k]==null), skipped: KINDS.filter(k => plan[k]==='skip') };
}
function dayOfKind(wk, kind) { return wk.days.find(d => d.kind===kind) || null; }

/* ---------------- Variants ---------------- */
function variantFor(slot, w) { return slot.variants[blockIndex(w) % slot.variants.length]; }
function exercisesFor(kind, w, sess) {
  const def = P.days[kind];
  if(!def || !def.exercises) return [];
  const pairCount = {};
  return def.exercises.map(slot => {
    const v = variantFor(slot, w);
    const pair = slot.pair || 'A';
    pairCount[pair] = (pairCount[pair]||0) + 1;
    const swapped = !!(sess && sess.swaps && sess.swaps[slot.slot]);
    const ex = swapped ? Object.assign({}, v.alt) : Object.assign({}, v);
    ex.slot = slot.slot; ex.anchor = !!slot.anchor; ex.swapped = swapped;
    ex.pair = pair; ex.label = `${pair}${pairCount[pair]}`;
    ex.altName = swapped ? v.name : v.alt.name;
    ex.newThisBlock = !swapped && !slot.anchor && w > 1 && blockIndex(w) !== blockIndex(w-1) && variantFor(slot, w-1).id !== v.id;
    return ex;
  });
}
// Core finisher rotates through the list by day and block so each day sees a different pair.
function coreFor(kind, w) { const order = Math.max(0, LIFT_KINDS.indexOf(kind)); return P.core[(order + blockIndex(w)*2) % P.core.length]; }
// Suggested cardio option for the week (you can always pick another).
function cardioPickFor(kind, w) { const o = P.days[kind].options; return o[(w-1) % o.length]; }
function allExercisesFor(kind) {
  const seen = new Set(), out = [];
  (P.days[kind].exercises||[]).forEach(slot => slot.variants.forEach(v => [v, v.alt].forEach(e => { if(e && !seen.has(e.id)) { seen.add(e.id); out.push(Object.assign({anchor:!!slot.anchor}, e)); } })));
  return out;
}
// Supersets: each round of a pair is ~2.2 min (both moves + rest), plus ~0.6 for each move done per side.
function estimateMinutes(kind, w, sess) {
  const sets = setsFor(w), exs = exercisesFor(kind, w, sess);
  let lift = 0;
  [...new Set(exs.map(e=>e.pair))].forEach(p => { const pe = exs.filter(e=>e.pair===p); lift += sets * (2.2 + pe.filter(e=>e.perSide).length*0.6); });
  lift = Math.round(lift);
  const core = hasCore(kind) ? P.meta.coreMinutes : 0;
  return { warm:P.meta.warmupMinutes, lift, core, total:P.meta.warmupMinutes+lift+core };
}

/* ---------------- History / progression ---------------- */
// Lift sessions in training order. Within a week, days follow the usual Squat → Press → Hinge → Pull order.
function liftSessions() {
  const out = [];
  Object.entries(store.sessions).forEach(([k, s]) => {
    const m = k.match(/^c(\d+)-w(\d+)-([a-z]+)$/);
    if(m && isLiftKind(m[3])) out.push({ cycle:+m[1], week:+m[2], kind:m[3], order:LIFT_KINDS.indexOf(m[3]), s });
  });
  return out.sort((a,b)=> a.cycle-b.cycle || a.week-b.week || a.order-b.order);
}
const hasLog = arr => Array.isArray(arr) && arr.some(x => x && (x.w!=null || x.r!=null));
// Every logged session of an exercise, whichever day it was on (rows show up on Press and Pull days).
function exerciseLogs(exId) {
  return liftSessions().filter(e => e.s.sets && hasLog(e.s.sets[exId])).map(e => ({ cycle:e.cycle, week:e.week, kind:e.kind, order:e.order, amrap: amrapFor(e.week), sets:e.s.sets[exId].filter(x=>x&&(x.w!=null||x.r!=null)) }));
}
function lastLog(kind, exId, cycle, week) {
  const order = LIFT_KINDS.indexOf(kind);
  const logs = exerciseLogs(exId).filter(l => l.cycle<cycle || (l.cycle===cycle && (l.week<week || (l.week===week && l.order<order))));
  return logs.length ? logs[logs.length-1] : null;
}
function fmtSets(sets, units) {
  const ws = [...new Set(sets.map(s=>s.w).filter(w=>w!=null))];
  const reps = sets.map(s=>s.r!=null?s.r:'–').join(', ');
  if(ws.length===1) return `${ws[0]} ${units} × ${reps}`;
  return sets.map(s=>`${s.w!=null?s.w:'–'}×${s.r!=null?s.r:'–'}`).join('  ');
}
// Suggest the next session's bell + reps. Sets 1-2 are working sets; with a max set, the last one is as many good reps as possible.
// Double progression: when the working sets hit the top of the range and the max set beats it by 2+, move up a bell.
function suggestNext(ex, last, w) {
  const sets = setsFor(w), amrap = amrapFor(w);
  const { lo, hi } = repRange(repsFor(ex, w));
  const units = store.settings.units, bw = ex.equip==='BW';
  const work = amrap ? sets-1 : sets;
  const out = (kind, weight, workReps, maxTarget, text) => ({ kind, weight, amrap, reps: amrap ? [...workReps.slice(0, work), maxTarget] : workReps.slice(0, sets), text });
  const fill = r => Array(sets).fill(r);
  if(!last) return out('new', null, fill(lo), lo, bw
    ? `First time. Sets 1 and 2: ${lo} clean reps.${amrap?' Set 3: as many good reps as you can.':''}`
    : `First time. Pick a bell you could do ${hi+3} reps with. Sets 1 and 2: ${lo} clean reps.${amrap?' Set 3: same bell, as many good reps as you can.':''} Log it and the app takes it from here.`);
  const logged = last.sets.filter(x => x && x.r!=null);
  const ws = last.sets.map(x=>x.w).filter(x=>x!=null);
  const weight = bw ? null : (ws.length ? Math.max(...ws) : null);
  // The last logged set was a max set if that session had one; treat the rest as working sets.
  const lastWasMax = logged.length >= 3 && last.amrap !== false;
  const workR = (lastWasMax ? logged.slice(0, -1) : logged).map(x=>x.r);
  const maxR = lastWasMax ? logged[logged.length-1].r : null;
  const nextMax = r => Math.max(hi, (maxR ?? hi) + 1);
  if(!workR.length) return out('hold', weight, fill(lo), hi, `Reps weren't logged last time. Stay at ${weight!=null?`${weight} ${units}`:'the same bell'} and aim for ${lo}-${hi}.`);
  const topped = workR.every(r => r >= hi) && (maxR==null || maxR >= hi + 2);
  if(topped) {
    if(bw) return out('up', null, fill(lo), lo, `Working sets hit ${hi}${maxR!=null?` and the max set got ${maxR}`:''}. Make it harder — the next variation or a slower lowering — and start again at ${lo}.`);
    const nw = weight!=null ? nextBell(weight) : null;
    if(weight!=null && nw==null) return out('add', weight, fill(hi), nextMax(), `You've topped out your heaviest bell. Keep it and make it harder: 3 seconds on the way down, or a pause at the hardest point.`);
    return out('up', nw, fill(lo), lo, nw!=null ? `Working sets hit ${hi}${maxR!=null?` and the max set got ${maxR}`:''}. Move up to the ${nw} ${units} bell and start again at ${lo}.` : `Working sets hit ${hi}. Move up a bell and start again at ${lo}.`);
  }
  const avg = workR.reduce((a,b)=>a+b,0)/workR.length;
  if(avg < lo - 2 && weight!=null) { const pw = prevBell(weight); if(pw!=null) return out('down', pw, fill(lo), lo, `Working sets fell well under ${lo}, so that bell is too heavy for now. Go back to ${pw} ${units} and own ${lo} clean reps.`); }
  const ext = arr => Array.from({length:work},(_,i)=> arr[Math.min(i, arr.length-1)]);
  if(workR.some(r => r < lo)) return out('hold', weight, ext(workR).map(r=>Math.max(lo, Math.min(hi, r))), nextMax(), `Same ${bw?'version':'bell'}. Get sets 1 and 2 to at least ${lo} before adding more.${amrap?` Max set: beat ${maxR ?? lo}.`:''}`);
  return out('add', weight, ext(workR).map(r => Math.min(hi, r + 1)), nextMax(), `Same ${bw?'version':'bell'}, one more rep on sets 1 and 2.${amrap?` Max set: beat ${maxR ?? hi}.`:''} Move up when both hit ${hi} and the max set gets ${hi+2}+.`);
}
const repsText = sg => sg.reps.map((r, i) => sg.amrap && i===sg.reps.length-1 ? `${r}+` : String(r)).join(', ');
const fmtSuggest = (sg, units) => sg.weight!=null ? `${sg.weight} ${units} × ${repsText(sg)}` : `${repsText(sg)} reps`;

/* ---------------- Counting ---------------- */
function weekStats(w) {
  const wk = buildWeek(w), cycle = store.settings.cycle;
  const planned = KINDS.filter(k => wk.plan[k] !== 'skip');
  const done = KINDS.filter(k => (getSession(sessionKey(cycle, w, k))||{}).done);
  // A good week = everything planned, with one miss allowed. Life happens.
  return { planned: planned.length, done: done.length, good: planned.length > 0 && done.length >= planned.length - 1, perfect: planned.length > 0 && planned.every(k => done.includes(k)), skipped: wk.skipped.length };
}
function cycleStats() { let p=0, d=0; for(let w=1; w<=WEEKS; w++) { const s = weekStats(w); p += s.planned; d += s.done; } return { planned:p, done:d }; }
function sessionProgress(kind, w, sess) {
  const exs = exercisesFor(kind, w, sess), sets = setsFor(w);
  let done = 0;
  exs.forEach(ex => { const arr = (sess && sess.sets && sess.sets[ex.id]) || []; for(let i=0;i<sets;i++) if(arr[i] && arr[i].done) done++; });
  return { done, total: exs.length*sets };
}
function liftSessionsDone() { let n=0; Object.entries(store.sessions).forEach(([k,s]) => { if(s.done && /-(squat|press|hinge|pull)$/.test(k)) n++; }); return n; }

/* ---------------- Reminders (Web Push via server/reminders) ---------------- */
const REMINDER_SERVER = ((typeof SPECK_CONFIG!=='undefined' && SPECK_CONFIG.reminderServer) || '').replace(/\/$/, '');
const isStandalone = () => (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform==='MacIntel' && navigator.maxTouchPoints > 1);
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
// Two reminders: a morning heads-up on training days, and an evening nudge if the session isn't done.
function reminderState() {
  const r = store.settings.reminders ||= { on:false, id:null };
  r.am ||= { on:true, time:'06:30' };
  r.pm ||= { on:true, time: r.time || '19:30' };
  return r;
}
const fmtClock = hhmm => { const [H, M] = hhmm.split(':').map(Number); return `${(H%12)||12}:${String(M).padStart(2,'0')} ${H<12?'AM':'PM'}`; };
const b64urlBytes = s => Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/') + '==='.slice((s.length+3)%4)), c => c.charCodeAt(0));

// One line on what a day holds, for the morning notification.
function daySummary(day, w) {
  if(CARDIO_KINDS.includes(day.kind)) { const o = cardioPickFor(day.kind, w); return `${o.name}. About 30 minutes.`; }
  const exs = exercisesFor(day.kind, w, getSession(day.key));
  const pairs = [...new Set(exs.map(e => e.pair))].map(p => exs.filter(e => e.pair===p).map(e => e.name.replace(/\s*\([^)]*\)/g, '')).join(' + '));
  return `${pairs.join(', ')}${hasCore(day.kind) ? ', then core' : ''}. ${setsLabel(w)}, about ${estimateMinutes(day.kind, w, getSession(day.key)).total} min.`;
}
// The next 4 weeks: which days have a session, and which of those are done.
function reminderPlan() {
  const plan = {}, info = {}, done = [], base = new Date(today.getFullYear(), today.getMonth(), today.getDate()), weeks = {};
  for(let i=0; i<28; i++) {
    const d = addDays(base, i), n = daysBetween(startDate(), d), w = Math.floor(n/7) + 1;
    if(w < 1 || w > WEEKS) continue;
    const day = (weeks[w] ||= buildWeek(w)).days[((n%7)+7)%7];
    if(day.kind==='rest') continue;
    plan[iso(d)] = day.def.name;
    if(i < 8) info[iso(d)] = daySummary(day, w);
    if((getSession(day.key)||{}).done) done.push(iso(d));
  }
  return { plan, info, done };
}
const reminderTimes = r => ({ am: r.am.on ? r.am.time : null, pm: r.pm.on ? r.pm.time : null });
// The service worker reads this to word the notification.
function writeSwState(st) {
  if(!('caches' in window)) return;
  caches.open('speck-state').then(c => c.put('./__state', new Response(JSON.stringify(st), { headers:{'Content-Type':'application/json'} }))).catch(()=>{});
}
// App icon badge: a dot on the Home Screen icon while today's session is still to do.
function updateBadge() {
  if(!('setAppBadge' in navigator) || !('Notification' in window) || Notification.permission!=='granted') return;
  const t = todayInfo();
  const pending = t.kind==='in' && t.day.kind!=='rest' && !(getSession(t.day.key)||{}).done;
  (pending ? navigator.setAppBadge(1) : navigator.clearAppBadge()).catch(()=>{});
}
let reminderTimer = null;
function scheduleReminderSync() {
  const r = store.settings.reminders;
  if(!r || !r.on || !REMINDER_SERVER) return;
  clearTimeout(reminderTimer); reminderTimer = setTimeout(syncReminders, 1500);
}
async function syncReminders() {
  const r = reminderState();
  if(!r.on || !REMINDER_SERVER) return;
  const { plan, info, done } = reminderPlan(), times = reminderTimes(r);
  writeSwState({ plan, info, done, ...times });
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    const res = await fetch(`${REMINDER_SERVER}/sync`, { method:'POST', headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ id:r.id, subscription: sub ? sub.toJSON() : undefined, tz: Intl.DateTimeFormat().resolvedOptions().timeZone, ...times, plan, done }) });
    r.error = res.ok ? null : `The reminder service answered ${res.status}.`;
    if(res.ok) r.lastSync = new Date().toISOString();
  } catch { r.error = 'Couldn’t reach the reminder service. It will retry next time you open the app.'; }
  saveRaw();
}
async function enableReminders() {
  const r = reminderState();
  if(isIOS() && !isStandalone()) { r.error = 'On iPhone, notifications only work from the Home Screen app. In Safari tap Share → Add to Home Screen, open it from there, and turn reminders on again.'; render(); return; }
  if(!pushSupported()) { r.error = 'This browser can’t receive push notifications.'; render(); return; }
  const perm = await Notification.requestPermission();
  if(perm !== 'granted') { r.error = 'Notifications are blocked for this app. Allow them in your phone’s Settings → Notifications.'; render(); return; }
  try {
    const cfg = await fetch(`${REMINDER_SERVER}/config`).then(x => x.json());
    const reg = await navigator.serviceWorker.ready;
    const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly:true, applicationServerKey: b64urlBytes(cfg.publicKey) });
    if(!sub) throw new Error('no subscription');
    if(!r.id) r.id = crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2,'0')).join('');
    r.on = true; r.error = null; saveRaw();
    await syncReminders();
  } catch(e) { r.on = false; r.error = `Couldn’t turn on reminders (${e.message || e}).`; saveRaw(); }
  updateBadge(); render();
}
async function disableReminders() {
  const r = reminderState();
  r.on = false; r.error = null; saveRaw(); render();
  try {
    if(REMINDER_SERVER && r.id) await fetch(`${REMINDER_SERVER}/sync`, { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ id:r.id, off:true }) });
    const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    if(sub) await sub.unsubscribe();
  } catch {}
}
async function testReminder() {
  const r = reminderState();
  try {
    await syncReminders();
    const res = await fetch(`${REMINDER_SERVER}/test`, { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ id:r.id }) }).then(x => x.json());
    r.error = res.ok ? null : `Test didn’t go through (push service said ${res.status || res.error}).`;
    r.testSent = !!res.ok;
  } catch { r.error = 'Couldn’t reach the reminder service.'; }
  saveRaw(); render();
}

/* ---------------- DOM helpers ---------------- */
function h(tag, props, ...children) {
  const el = document.createElement(tag);
  if(props) Object.entries(props).forEach(([k,v]) => {
    if(v==null || v===false) return;
    if(k==='style'&&typeof v==='object') Object.assign(el.style,v);
    else if(k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(),v);
    else if(k==='className') el.className=v;
    else if(k==='innerHTML') el.innerHTML=v;
    else el.setAttribute(k,v===true?'':v);
  });
  children.flat(Infinity).forEach(c => {
    if(c==null||c===false) return;
    el.appendChild(typeof c==='string'||typeof c==='number' ? document.createTextNode(String(c)) : c);
  });
  return el;
}
const ICONS = {
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M4.3 4.3l1.4 1.4M18.3 18.3l1.4 1.4M2.5 12h2M19.5 12h2M4.3 19.7l1.4-1.4M18.3 5.7l1.4-1.4"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  chart: '<path d="M5 20v-8M11 20V5M17 20v-5"/><path d="M3 20h18"/>',
  sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  back: '<path d="M14.5 5.5L8 12l6.5 6.5"/>',
  chev: '<path d="M9.5 5.5L16 12l-6.5 6.5"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  timer: '<circle cx="12" cy="13.5" r="7.5"/><path d="M12 9.5v4l2.5 1.5M9.5 2.5h5"/>',
  swap: '<path d="M6.5 8h11l-3-3M17.5 16h-11l3 3"/>',
  close: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  plus: '<path d="M12 5.5v13M5.5 12h13"/>',
  edit: '<path d="M4 20h4.5L19 9.5 14.5 5 4 15.5V20z"/>',
  dash: '<path d="M6 12h12"/>',
  bell: '<path d="M8.3 11.2L7.2 6.4a2.4 2.4 0 0 1 2.3-2.9h5a2.4 2.4 0 0 1 2.3 2.9l-1.1 4.8" stroke-width="2.3"/><path d="M12 9.2a6.4 6.4 0 0 0-4.6 10.9c.3.3.7.4 1.1.4h7c.4 0 .8-.1 1.1-.4A6.4 6.4 0 0 0 12 9.2z" fill="currentColor" stroke="none"/>',
  calFill: '<path d="M7 4h10a4 4 0 0 1 4 4v.6H3V8a4 4 0 0 1 4-4zM3 10.4h18V17a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4z" fill="currentColor" stroke="none"/><path d="M8 2.8v2.4M16 2.8v2.4" stroke-width="2.2"/>',
  bars: '<path d="M5.5 18.5v-4M12 18.5v-13M18.5 18.5v-8.5" stroke-width="4.2"/>',
};
function icon(name, size) {
  const el = document.createElementNS('http://www.w3.org/2000/svg','svg');
  el.setAttribute('viewBox','0 0 24 24'); el.setAttribute('width',size||22); el.setAttribute('height',size||22);
  el.setAttribute('fill','none'); el.setAttribute('stroke','currentColor'); el.setAttribute('stroke-width','1.9'); el.setAttribute('stroke-linecap','round'); el.setAttribute('stroke-linejoin','round');
  el.setAttribute('aria-hidden','true'); el.classList.add('ic');
  el.innerHTML = ICONS[name] || '';
  return el;
}
const dot = (tone, cls) => h('span',{className:`dot${cls?' '+cls:''}`,style:{background:col(tone)}});
function checkDot(tone) { const d = h('span',{className:'dot done',style:{background:fill(tone)}}); d.appendChild(icon('check',14)); return d; }

/* ---------------- Rest timer (outside the re-rendered tree) ---------------- */
const timer = { remaining:0, total:0, id:null };
const timerEl = () => document.getElementById('rest-timer');
function startTimer(sec) {
  stopTimer(false);
  timer.total = sec; timer.remaining = sec;
  timer.id = setInterval(() => { timer.remaining--; if(timer.remaining<=0) { stopTimer(true); return; } drawTimer(); }, 1000);
  drawTimer();
}
function stopTimer(finished) {
  if(timer.id) clearInterval(timer.id);
  timer.id = null;
  const el = timerEl();
  document.documentElement.classList.remove('timer-on');
  if(finished) {
    if(navigator.vibrate) navigator.vibrate([120,60,120]);
    el.className = 'rest-timer done';
    el.innerHTML = '';
    el.appendChild(h('span',{className:'rest-timer-text'},'Rest done. Next set.'));
    el.appendChild(h('button',{className:'pill-btn','aria-label':'Dismiss',onClick:()=>{ el.className='rest-timer'; }},icon('close',18)));
    setTimeout(()=>{ if(el.className==='rest-timer done') el.className='rest-timer'; }, 4000);
  } else el.className = 'rest-timer';
}
function drawTimer() {
  const el = timerEl();
  document.documentElement.classList.add('timer-on');
  el.className = 'rest-timer show';
  el.innerHTML = '';
  const pct = timer.total ? (timer.remaining/timer.total)*100 : 0;
  el.appendChild(h('div',{className:'rest-timer-bar'},h('div',{className:'rest-timer-fill',style:{width:pct+'%'}})));
  el.appendChild(h('span',{className:'rest-timer-label'},'Rest'));
  el.appendChild(h('span',{className:'rest-timer-text'},`${Math.floor(timer.remaining/60)}:${String(timer.remaining%60).padStart(2,'0')}`));
  el.appendChild(h('button',{className:'pill-btn',onClick:()=>{ timer.remaining+=15; timer.total+=15; drawTimer(); }},'+15'));
  el.appendChild(h('button',{className:'pill-btn',onClick:()=>stopTimer(false)},'Skip'));
}

/* ---------------- Navigation state ---------------- */
function openScreen(sc) { state.screen = sc; state.restore = null; state.dataMsg = null; state.sheet = null; state.exOpen = {}; state.focusEx = null; state.warmupOpen = null; render(); }
function closeScreen() { const back = state.screen && state.screen.back; if(!back) stopTimer(false); state.screen = back || null; render(); }
function openSession(w, di, from) { openScreen({ type:'session', week:w, di, from: from || state.tab }); }
function openSheet(sh) { state.sheet = sh; render(); }
function closeSheet() { state.sheet = null; render(); }

let noteTimer = null, nextPlanTimer = null, pendingNote = null;
function flushNote() { if(noteTimer) clearTimeout(noteTimer); noteTimer = null; if(pendingNote) { const f = pendingNote; pendingNote = null; f(); } }

// Two pages side by side from 800px: a Duo opened sideways, a phone on its side, an iPad.
// Each page is exactly half the screen, so the gap between them sits on the crease.
const wideMq = window.matchMedia('(min-width: 800px)');
const isWide = () => wideMq.matches;
function pages(app) { const l = h('div',{className:'page'}), r = h('div',{className:'page'}); app.appendChild(h('div',{className:'pages'}, l, r)); return [l, r]; }
// Folding or turning mid-workout keeps the exercise you were on in view. By the time a resize
// is reported the page has already moved, so the place is noted while scrolling at a steady width.
let place = null, placeW = window.innerWidth, wasWide = isWide(), settling = 0;
window.addEventListener('scroll', () => {
  if(window.innerWidth !== placeW || Date.now() < settling) return;
  const c = window.scrollY > 44 && [...document.querySelectorAll('.card.ex')].find(x => x.getBoundingClientRect().bottom > 140);
  place = c ? c.dataset.ex : null;
}, { passive:true });
window.addEventListener('resize', () => {
  if(!state || window.innerWidth === placeW) return;
  placeW = window.innerWidth; settling = Date.now() + 400;
  if(isWide() !== wasWide) { wasWide = isWide(); render(); }
  if(!place || !state.screen) return;
  const id = place;
  requestAnimationFrame(() => requestAnimationFrame(() => { const el = document.querySelector(`.card.ex[data-ex="${id}"]`); if(el) el.scrollIntoView({ block:'start' }); }));
});

function render() {
  flushNote();
  if(nextPlanTimer) { clearTimeout(nextPlanTimer); nextPlanTimer = null; }
  state.nextPlanCtx = null;
  const viewKey = state.screen ? `${state.screen.type}:${state.screen.week||''}:${state.screen.di??''}` : `tab:${state.tab}:${state.week}`;
  const viewChanged = viewKey !== state.lastViewKey;
  const savedScroll = window.scrollY;
  state.lastViewKey = viewKey;
  const app = document.getElementById('app');
  app.innerHTML = '';
  document.body.classList.toggle('has-tabbar', !state.screen);
  document.body.classList.toggle('sheet-open', !!state.sheet);

  if(state.screen && state.screen.type==='session') renderSession(app);
  else if(state.screen && state.screen.type==='settings') renderSettingsScreen(app);
  else {
    if(state.tab==='plan') renderPlan(app);
    else if(state.tab==='progress') renderProgress(app);
    else renderToday(app);
    app.appendChild(tabbar());
  }
  if(state.sheet) app.appendChild(renderSheet());
  updateBadge();

  requestAnimationFrame(()=>{
    if(viewChanged) window.scrollTo(0, 0); else window.scrollTo(0, savedScroll);
    syncNav();
    if(viewChanged && state.tab==='plan' && !state.screen) { const b = document.querySelector('.wk-chip.active'); if(b) b.scrollIntoView({behavior:'instant',inline:'center',block:'nearest'}); }
  });
}

function tabbar() {
  const bar = h('nav',{className:'tabbar',role:'tablist'});
  [{id:'today',ic:'bell',label:'Today'},{id:'plan',ic:'calFill',label:'Plan'},{id:'progress',ic:'bars',label:'Progress'}].forEach(t => {
    bar.appendChild(h('button',{className:`tab${state.tab===t.id?' active':''}`,role:'tab','aria-selected':state.tab===t.id?'true':'false',onClick:()=>{state.tab=t.id;render();}},icon(t.ic,24),h('span',{className:'tab-label'},t.label)));
  });
  return bar;
}
// Tab roots: large title in the content; the small centred title fades in once it scrolls away.
function largeTitle(title, sub, trailing) {
  const f = document.createDocumentFragment();
  f.appendChild(h('div',{className:'nav root','aria-hidden':'true'},h('span',{className:'nav-title'},title)));
  f.appendChild(h('header',{className:'lt'},h('div',{className:'lt-row'},h('h1',{className:'lt-title'},title),trailing||null),sub?h('div',{className:'lt-sub'},sub):null));
  return f;
}
// Pushed screens: glass back button, centred title on scroll, optional glass button on the right.
function pushedHeader(title, sub, { back='Back', trailing=null, color=null }={}) {
  const f = document.createDocumentFragment();
  f.appendChild(h('div',{className:'nav'},
    h('button',{className:'icon-btn glass back','aria-label':`Back to ${back}`,onClick:closeScreen},icon('back',24)),
    h('span',{className:'nav-title','aria-hidden':'true'},title),
    trailing || h('span',{className:'nav-gap'})));
  f.appendChild(h('header',{className:'lt pushed'},h('h1',{className:'lt-title',style:color?{color}:null},title),sub?h('div',{className:'lt-sub'},sub):null));
  return f;
}
const syncNav = () => document.body.classList.toggle('scrolled', window.scrollY > 44);
window.addEventListener('scroll', syncNav, { passive:true });
function section(title, trailing) { const s = h('section',{className:'sec'}); if(title) s.appendChild(h('div',{className:'sec-head'},h('h2',{className:'sec-title'},title),trailing||null)); return s; }
function todayInfo() {
  if(todayWeekIdx < 0) return { kind:'before' };
  if(todayWeekIdx >= WEEKS) return { kind:'after' };
  const wk = buildWeek(todayWeekIdx+1);
  return { kind:'in', wk, day:wk.days[todayDowIdx], di:todayDowIdx };
}
// next scheduled, not-done session strictly after (week w, day di)
function nextKeySession(w, di) {
  for(let ww=w; ww<=WEEKS; ww++) {
    const wk = buildWeek(ww);
    for(let i=(ww===w?di+1:0); i<7; i++) if(wk.days[i].kind!=='rest' && !(getSession(wk.days[i].key)||{}).done) return { wk, day:wk.days[i], di:i };
  }
  return null;
}
function sessionMeta(day, w) {
  if(isLiftKind(day.kind)) return `${P.meta.sessionMinutes} min · ${day.def.muscles}`;
  if(isCardioKind(day.kind)) { const sess = getSession(day.key)||{}; const o = day.def.options.find(x=>x.id===sess.choice) || cardioPickFor(day.kind, w); return `${P.meta.sessionMinutes} min · ${o.name}`; }
  return '';
}

/* ---------------- Today tab ---------------- */
function renderToday(app) {
  const t = todayInfo();
  const wk = t.wk || buildWeek(t.kind==='before' ? 1 : WEEKS);
  const [left, right] = pages(app);
  left.appendChild(largeTitle('Today', `${fmtLong(today)} · Week ${wk.week} · ${wk.block.name}`,
    h('button',{className:'icon-btn','aria-label':'Settings',onClick:()=>openScreen({type:'settings'})},icon('sliders'))));
  left.appendChild(heroCard(t, wk));
  left.appendChild(walkCard(wk));
  const sec = section('This week', h('button',{className:'text-btn',onClick:()=>openSheet({type:'editWeek',week:wk.week})},'Edit'));
  sec.appendChild(weekStrip(wk));
  sec.appendChild(sessionList(wk, 'today'));
  right.appendChild(sec);
}

function heroCard(t, wk) {
  const card = h('div',{className:'hero'});
  if(t.kind==='in' && t.day.kind!=='rest') {
    const day = t.day, def = day.def, sess = getSession(day.key)||{}, tone = def.tone;
    const lift = isLiftKind(day.kind);
    const prog = lift ? sessionProgress(day.kind, wk.week, sess) : null;
    const est = lift ? estimateMinutes(day.kind, wk.week, sess) : null;
    card.appendChild(h('div',{className:'eyebrow',style:{color:ink(tone)}}, sess.done ? 'Completed' : 'Today’s session'));
    card.appendChild(h('div',{className:'hero-title'},def.name));
    card.appendChild(h('div',{className:'hero-sub'},def.muscles));
    // The first lift of the day, moving, so you know what you're walking into.
    const lead = lift ? MOVES.figure(exercisesFor(day.kind, wk.week, sess)[0].id, tone, { units: store.settings.units, small:true }) : null;
    if(lead) { card.classList.add('has-fig'); card.appendChild(h('div',{className:'hero-fig'}, lead)); }
    const chips = h('div',{className:'chips'});
    if(lift) { const np = new Set(exercisesFor(day.kind, wk.week, sess).map(e=>e.pair)).size; chips.appendChild(chip(`~${est.total} min`)); chips.appendChild(chip(setsLabel(wk.week))); chips.appendChild(chip(`${np} supersets${hasCore(day.kind)?' + core':''}`)); }
    else { const o = def.options.find(x=>x.id===sess.choice) || cardioPickFor(day.kind, wk.week); chips.appendChild(chip(`${P.meta.sessionMinutes} min`)); chips.appendChild(chip(o.name)); }
    card.appendChild(chips);
    if(lift && prog.done>0 && !sess.done) card.appendChild(h('div',{className:'prog'},h('div',{className:'prog-bar'},h('div',{className:'prog-fill',style:{width:`${Math.round(prog.done/prog.total*100)}%`,background:col(tone)}})),h('span',{className:'prog-text'},`${prog.done}/${prog.total} sets`)));
    const label = sess.done ? 'View session' : (lift && prog.done>0) ? 'Continue' : 'Start';
    card.appendChild(h('button',{className:`btn-primary${sess.done?' quiet':''}`,style: sess.done?null:{background:fill(tone)},onClick:()=>openSession(wk.week, t.di, 'today')}, sess.done ? icon('check',20) : null, label));
  } else if(t.kind==='in') {
    const nx = nextKeySession(wk.week, t.di);
    card.appendChild(h('div',{className:'eyebrow'},'Rest day'));
    card.appendChild(h('div',{className:'hero-title'},'Rest & walk'));
    card.appendChild(h('div',{className:'hero-sub'},P.days.rest.note));
    if(nx) {
      const row = h('div',{className:'next-up'});
      row.appendChild(h('button',{className:'btn-secondary',onClick:()=>openSession(nx.wk.week, nx.di, 'today')}, dot(nx.day.def.tone), `Next: ${nx.day.def.name} · ${nx.day.dowName} ${nx.day.date}`, icon('chev',18)));
      if(nx.wk.week===wk.week) row.appendChild(h('button',{className:'text-btn',onClick:()=>{ assignDay(wk.week, t.di, nx.day.kind); render(); }},'Do it today instead'));
      card.appendChild(row);
    } else card.appendChild(h('div',{className:'hero-note'},'Nothing else scheduled this cycle.'));
  } else if(t.kind==='before') {
    const first = buildWeek(1).days.find(d => d.kind!=='rest');
    card.appendChild(h('div',{className:'eyebrow'},'Cycle not started'));
    card.appendChild(h('div',{className:'hero-title'},`Starts ${fmtLong(startDate())}`));
    card.appendChild(h('div',{className:'hero-sub'},`Four 30-minute kettlebell sessions, two 30-minute cardio sessions, and walks whenever you can. ${first ? `First up: ${first.def.name}.` : ''}`));
    const row = h('div',{className:'next-up'});
    if(first) row.appendChild(h('button',{className:'btn-secondary',onClick:()=>openSession(1, first.dow, 'today')}, dot(first.def.tone), `Preview ${first.def.name}`, icon('chev',18)));
    row.appendChild(h('button',{className:'text-btn',onClick:()=>{ store.settings.startDate = iso(mondayOf(new Date())); saveStore(); computeToday(); state.week = 0; render(); }},'Start this week instead'));
    card.appendChild(row);
  } else {
    card.appendChild(h('div',{className:'eyebrow'},'Cycle complete'));
    card.appendChild(h('div',{className:'hero-title'},`${WEEKS} weeks done`));
    card.appendChild(h('div',{className:'hero-sub'},'Start the next cycle from Progress. Your lift history carries over.'));
    card.appendChild(h('button',{className:'btn-secondary',onClick:()=>{state.tab='progress';render();}},'Go to Progress'));
  }
  return card;
}
const chip = txt => h('span',{className:'chip'},txt);

// Walks: tap every time you go. Counted per day, totalled per week.
function walkCard(wk) {
  const inCycle = todayWeekIdx>=0 && todayWeekIdx<WEEKS;
  const todayIso = iso(today), n = walksOn(todayIso), week = walksInWeek(wk.week), goal = P.meta.walkGoal;
  const card = h('div',{className:'card walk-card'});
  card.appendChild(h('div',{className:'walk-row'},
    h('div',{className:'walk-text'},
      h('div',{className:'card-title'},'Walks'),
      h('div',{className:'walk-sub'}, `${n ? `${n} today · ` : ''}${inCycle ? `${week} this week` : 'Any length counts'}${inCycle && goal ? ` · goal ${goal}+` : ''}`)),
    n ? h('button',{className:'pill-btn','aria-label':'Remove a walk',onClick:()=>{ addWalk(todayIso,-1); render(); }},icon('dash',18)) : null,
    h('button',{className:'btn-primary sm walk-add',style:{background:fill('green')},onClick:()=>{ addWalk(todayIso,1); if(navigator.vibrate) navigator.vibrate(20); render(); }},icon('plus',18),'Walk')));
  if(inCycle && goal) {
    const dots = h('div',{className:'walk-dots'});
    for(let i=0; i<Math.max(goal, week); i++) dots.appendChild(h('span',{className:`walk-dot${i<week?' on':''}`}));
    card.appendChild(dots);
  }
  return card;
}

function weekStrip(wk) {
  const strip = h('div',{className:'strip'});
  wk.days.forEach((day, di) => {
    const isToday = wk.week===todayWeekIdx+1 && di===todayDowIdx;
    const sess = getSession(day.key)||{};
    const has = day.kind!=='rest';
    const b = h('button',{className:`dp${isToday?' today':''}${has?' has':''}`,'aria-label':`${day.dowName} ${day.date}${has?': '+day.def.name:''}`,onClick:()=> has ? openSession(wk.week, di, state.tab) : openSheet({type:'day',week:wk.week,dow:di})});
    b.appendChild(h('span',{className:'dp-d'},DOW1[di]));
    b.appendChild(h('span',{className:'dp-n'},String(day.dateObj.getDate())));
    b.appendChild(has ? (sess.done ? checkDot(day.def.tone) : dot(day.def.tone)) : h('span',{className:'dot none'}));
    const walks = walksOn(iso(day.dateObj));
    b.appendChild(h('span',{className:'dp-w'}, walks ? `${walks} walk${walks>1?'s':''}` : ''));
    strip.appendChild(b);
  });
  return strip;
}

function sessionList(wk, from) {
  const wrap = h('div',{className:'list-wrap'});
  const list = h('div',{className:'list'});
  wk.days.filter(d => d.kind!=='rest').forEach(day => {
    const sess = getSession(day.key)||{}, def = day.def;
    const lift = isLiftKind(day.kind);
    const prog = lift ? sessionProgress(day.kind, wk.week, sess) : null;
    const isToday = wk.week===todayWeekIdx+1 && day.dow===todayDowIdx;
    const row = h('button',{className:`row${sess.done?' done':''}`,onClick:()=>openSession(wk.week, day.dow, from)});
    row.appendChild(sess.done ? checkDot(def.tone) : dot(def.tone,'lg'));
    row.appendChild(h('div',{className:'row-body'},
      h('div',{className:'row-title'},def.name, isToday ? h('span',{className:'tag',style:{color:ink(def.tone),background:tint(def.tone,14)}},'Today') : null),
      h('div',{className:'row-sub'},`${day.dowName}, ${day.date} · ${sessionMeta(day, wk.week)}`),
    ));
    row.appendChild(h('span',{className:'row-trail'}, sess.done ? 'Done' : (lift && prog.done>0 ? `${prog.done}/${prog.total}` : null), icon('chev',18)));
    list.appendChild(row);
  });
  wk.skipped.forEach(k => {
    const def = P.days[k];
    const row = h('div',{className:'row muted'});
    row.appendChild(h('span',{className:'dot none'}));
    row.appendChild(h('div',{className:'row-body'},h('div',{className:'row-title'},def.name),h('div',{className:'row-sub'},'Skipped this week')));
    row.appendChild(h('button',{className:'text-btn',onClick:()=>{ skipKind(wk.week, k, false); render(); }},'Undo'));
    list.appendChild(row);
  });
  if(list.children.length) wrap.appendChild(list);
  wk.unscheduled.forEach(k => {
    const def = P.days[k];
    wrap.appendChild(h('div',{className:'banner',style:{background:tint(def.tone,12)}},
      h('div',{className:'banner-text'},dot(def.tone),h('span',null,`${def.name} isn’t on a day this week.`)),
      h('div',{className:'banner-actions'},
        h('button',{className:'btn-secondary sm',onClick:()=>openSheet({type:'pickDay',week:wk.week,kind:k})},'Pick a day'),
        h('button',{className:'text-btn',onClick:()=>{ skipKind(wk.week, k, true); render(); }},'Skip this week'),
      )));
  });
  if(!wk.days.some(d=>d.kind!=='rest') && !wk.unscheduled.length) wrap.appendChild(h('div',{className:'empty'},'Nothing scheduled. Tap Edit to plan the week.'));
  return wrap;
}

/* ---------------- Sheets ---------------- */
function renderSheet() {
  const sh = state.sheet;
  const wrap = h('div',{className:'sheet-wrap'});
  wrap.appendChild(h('div',{className:'sheet-backdrop',onClick:closeSheet}));
  const panel = h('div',{className:'sheet',role:'dialog','aria-modal':'true'});
  panel.appendChild(h('div',{className:'sheet-grab'}));
  const wk = buildWeek(sh.week);
  const whereIs = k => { const v = wk.plan[k]; return v==='skip' ? 'Skipped' : v==null ? 'Not scheduled' : DOW[v]; };

  if(sh.type==='move') {
    const ex = sh.ex;
    panel.appendChild(h('div',{className:'sheet-title'},ex.name));
    panel.appendChild(h('div',{className:'sheet-sub'},`${ex.equip==='BW'?'Bodyweight':'Kettlebell'}${ex.perSide?' · each side':''}`));
    const fig = MOVES.figure(ex.id, sh.tone, { units: store.settings.units });
    if(fig) panel.appendChild(h('div',{className:'mv-box lg'}, fig));
    panel.appendChild(h('p',{className:'ex-cue'},ex.cue));
    if(ex.spine) panel.appendChild(h('p',{className:'ex-spine'},ex.spine));
    panel.appendChild(h('div',{className:'sheet-foot'},h('button',{className:'btn-primary sm',style:{background:'var(--fill-blue)'},onClick:closeSheet},'Done')));
  }
  else if(sh.type==='day') {
    const day = wk.days[sh.dow];
    panel.appendChild(h('div',{className:'sheet-title'},`${day.dowName}, ${day.date}`));
    panel.appendChild(h('div',{className:'sheet-sub'},'What’s on this day?'));
    const list = h('div',{className:'sheet-list'});
    [...KINDS,'rest'].forEach(k => {
      const def = P.days[k], sel = day.kind===k;
      const hint = k==='rest' ? '' : (wk.plan[k]===sh.dow ? 'This day' : whereIs(k));
      list.appendChild(h('button',{className:`opt${sel?' selected':''}`,onClick:()=>{ assignDay(sh.week, sh.dow, k); closeSheet(); }},
        k==='rest' ? h('span',{className:'dot none'}) : dot(def.tone,'lg'),
        h('div',{className:'opt-body'},h('div',{className:'opt-title'},def.name),hint?h('div',{className:'opt-hint'},hint):null),
        sel ? h('span',{className:'opt-check'},icon('check',20)) : null));
    });
    panel.appendChild(list);
  }
  else if(sh.type==='pickDay') {
    const def = P.days[sh.kind];
    panel.appendChild(h('div',{className:'sheet-title'},`Pick a day for ${def.name}`));
    panel.appendChild(h('div',{className:'sheet-sub'},`Week ${sh.week} · ${wk.startDate} – ${wk.endDate}`));
    const list = h('div',{className:'sheet-list'});
    wk.days.forEach(day => {
      const occupied = day.kind!=='rest';
      list.appendChild(h('button',{className:'opt',onClick:()=>{ assignDay(sh.week, day.dow, sh.kind); closeSheet(); }},
        occupied ? dot(day.def.tone,'lg') : h('span',{className:'dot none'}),
        h('div',{className:'opt-body'},h('div',{className:'opt-title'},`${day.dowName}, ${day.date}`),h('div',{className:'opt-hint'}, occupied ? `${day.def.name} moves off this day` : 'Free')),
        icon('chev',18)));
    });
    panel.appendChild(list);
    panel.appendChild(h('button',{className:'text-btn block',onClick:()=>{ skipKind(sh.week, sh.kind, true); closeSheet(); }},'Skip this week instead'));
  }
  else if(sh.type==='editWeek') {
    panel.appendChild(h('div',{className:'sheet-title'},`Week ${sh.week}`));
    panel.appendChild(h('div',{className:'sheet-sub'},`${wk.startDate} – ${wk.endDate} · tap a day to move a session`));
    KINDS.forEach(k => {
      const def = P.days[k], v = wk.plan[k];
      const blockEl = h('div',{className:'edit-row'});
      blockEl.appendChild(h('div',{className:'edit-head'},dot(def.tone,'lg'),h('span',{className:'edit-name'},def.name),h('span',{className:'edit-where'},whereIs(k))));
      const seg = h('div',{className:'seg7'});
      for(let d=0; d<7; d++) {
        const sel = v===d;
        const other = KINDS.find(o => o!==k && wk.plan[o]===d);
        const b = h('button',{className:`seg${sel?' on':''}${other?' taken':''}`,'aria-label':`${DOW[d]}${other?' ('+P.days[other].name+')':''}`,onClick:()=>{ assignDay(sh.week, d, k); render(); }},DOW1[d]);
        if(sel) { b.style.background = fill(def.tone); }
        else if(other) { b.appendChild(h('span',{className:'seg-dot',style:{background:col(P.days[other].tone)}})); }
        seg.appendChild(b);
      }
      seg.appendChild(h('button',{className:`seg skip${v==='skip'?' on':''}`,onClick:()=>{ skipKind(sh.week, k, v!=='skip'); render(); }},'Skip'));
      blockEl.appendChild(seg);
      panel.appendChild(blockEl);
    });
    const foot = h('div',{className:'sheet-foot'});
    if(isWeekEdited(sh.week)) foot.appendChild(h('button',{className:'text-btn',onClick:()=>{ resetWeek(sh.week); render(); }},'Reset to usual schedule'));
    foot.appendChild(h('button',{className:'btn-primary sm',style:{background:'var(--fill-blue)'},onClick:closeSheet},'Done'));
    panel.appendChild(foot);
  }
  wrap.appendChild(panel);
  return wrap;
}

/* ---------------- Plan tab ---------------- */
function renderPlan(app) {
  const [left, right] = pages(app);
  const wNum = state.week + 1;
  const wk = buildWeek(wNum), block = wk.block, sets = setsFor(wNum);
  left.appendChild(largeTitle('Plan', `${WEEKS}-week cycle · ${fmt(startDate())} → ${fmt(addDays(startDate(), WEEKS*7-1))} · Cycle ${store.settings.cycle}`));

  // Block timeline
  const tl = h('div',{className:'timeline'});
  P.blocks.forEach(b => {
    const cur = b.weeks.includes(wNum);
    const seg = h('button',{className:`tl-seg${cur?' cur':''}`,style:{flex:b.weeks.length,background: cur ? tint(b.tone,24) : tint(b.tone,12), color: ink(b.tone)},onClick:()=>{state.week=b.weeks[0]-1;render();}},
      h('span',{className:'tl-name'},b.name),h('span',{className:'tl-weeks'},`Wk ${b.weeks[0]}–${b.weeks[b.weeks.length-1]}`));
    tl.appendChild(seg);
  });
  left.appendChild(h('div',{className:'pad'},tl));

  // Week chips
  const chips = h('div',{className:'wk-chips'});
  for(let i=0;i<WEEKS;i++) {
    const b = getBlock(i+1), isCurr = i===todayWeekIdx, active = state.week===i;
    const c = h('button',{className:`wk-chip${active?' active':''}${isCurr?' now':''}`,onClick:()=>{state.week=i;render();}},String(i+1));
    if(active) { c.style.background = fill(b.tone); }
    else if(isCurr) { c.style.boxShadow = `inset 0 0 0 1.5px ${col(b.tone)}`; c.style.color = ink(b.tone); }
    chips.appendChild(c);
  }
  left.appendChild(chips);

  // Week card
  const stats = weekStats(wNum);
  const sec = section(`Week ${wNum}`, h('button',{className:'text-btn',onClick:()=>openSheet({type:'editWeek',week:wNum})},'Edit'));
  const card = h('div',{className:'card'});
  card.appendChild(h('div',{className:'card-row'},
    h('span',{className:'card-date'},`${wk.startDate} – ${wk.endDate}`),
    h('span',{className:'tag',style:{color:ink(block.tone),background:tint(block.tone,14)}},block.name)));
  const rx = h('div',{className:'chips'}); rx.appendChild(chip(setsLabel(wNum))); rx.appendChild(chip(`RPE ${block.rpe}`)); rx.appendChild(chip(`Rest ${block.rest}`)); card.appendChild(rx);
  card.appendChild(h('p',{className:'card-text'},block.focus));
  card.appendChild(h('div',{className:'prog'},h('div',{className:'prog-bar'},h('div',{className:'prog-fill',style:{width:`${stats.planned?Math.round(stats.done/stats.planned*100):0}%`,background:col(block.tone)}})),h('span',{className:'prog-text'},`${stats.done}/${stats.planned}`)));
  sec.appendChild(card);
  sec.appendChild(weekStrip(wk));
  sec.appendChild(sessionList(wk, 'plan'));
  left.appendChild(sec);

  // This block's sessions
  const lifts = section('This block’s sessions');
  const lcard = h('div',{className:'card'});
  LIFT_KINDS.forEach((k, i) => {
    const def = P.days[k];
    const g = h('div',{className:'lift-group'});
    g.appendChild(h('div',{className:'lift-group-head',style:{color:ink(def.tone)}},dot(def.tone),def.name,h('span',{className:'lift-group-sub'},def.muscles)));
    exercisesFor(k, wNum, null).forEach((ex, j) => g.appendChild(h('button',{className:'lift-line tap',onClick:()=>openSheet({type:'move',week:wNum,ex,tone:def.tone})},h('span',{className:'lift-n'},ex.label),h('span',{className:'lift-name'},ex.name),ex.anchor?h('span',{className:'tag sm'},'Anchor'):null,ex.newThisBlock?h('span',{className:'tag sm tint'},'New'):null,MOVES.has(ex.id)?h('span',{className:'lift-play'},icon('chev',16)):null)));
    if(hasCore(k)) g.appendChild(h('div',{className:'lift-line core'},h('span',{className:'lift-n'},'+'),h('span',{className:'lift-name'},'Core: '+coreFor(k, wNum).map(c=>c.name).join(' · '))));
    lcard.appendChild(g);
  });
  CARDIO_KINDS.forEach(k => {
    const def = P.days[k];
    const g = h('div',{className:'lift-group'});
    g.appendChild(h('div',{className:'lift-group-head',style:{color:ink(def.tone)}},dot(def.tone),def.name,h('span',{className:'lift-group-sub'},`${P.meta.sessionMinutes} min`)));
    g.appendChild(h('div',{className:'lift-line'},h('span',{className:'lift-n'},'→'),h('span',{className:'lift-name'},`This week: ${cardioPickFor(k, wNum).name}`)));
    lcard.appendChild(g);
  });
  lifts.appendChild(lcard);
  right.appendChild(lifts);

  // Guidelines
  const g = section('Guidelines');
  const groups = [
    { id:'habits', title:'Making it stick', items:P.habits },
    { id:'spine', title:'Spine-safe rules', items:P.spine },
    { id:'prog', title:'How to progress', items:P.progression.rules },
    { id:'hr', title:'Cardio effort', items:P.hrZones.map(z => `${z.z} · ${z.r} bpm · ${z.d}`) },
  ];
  const gcard = h('div',{className:'list'});
  groups.forEach(gr => {
    const open = !!state.groupOpen[gr.id];
    gcard.appendChild(h('button',{className:'row fold',onClick:()=>{state.groupOpen[gr.id]=!open;render();}},h('div',{className:'row-body'},h('div',{className:'row-title'},gr.title)),h('span',{className:`row-trail arrow${open?' open':''}`},icon('chev',18))));
    if(open) { const ul = h('ol',{className:'rules'}); gr.items.forEach(t => ul.appendChild(h('li',null,t))); gcard.appendChild(ul); }
  });
  g.appendChild(gcard);
  right.appendChild(g);
}

/* ---------------- Progress tab ---------------- */
function renderProgress(app) {
  const [left, right] = pages(app);
  const cs = cycleStats(), pct = cs.planned ? Math.round(cs.done/cs.planned*100) : 0;
  const curBlock = getBlock(Math.min(Math.max(todayWeekIdx+1,1),WEEKS));
  left.appendChild(largeTitle('Progress', `Cycle ${store.settings.cycle} · ${cs.done} of ${cs.planned} sessions`));
  const circumference = 2*Math.PI*26, dashoffset = circumference - (pct/100)*circumference;
  const ring = h('div',{className:'card ring-card'},
    h('div',{className:'ring',innerHTML:`<svg width="76" height="76" viewBox="0 0 64 64"><circle cx="32" cy="32" r="26" fill="none" stroke="var(--fill-3)" stroke-width="8"/><circle class="ring-arc" cx="32" cy="32" r="26" fill="none" stroke="${col(curBlock.tone)}" stroke-width="8" stroke-linecap="round" stroke-dasharray="${circumference}" stroke-dashoffset="${dashoffset}"/></svg><div class="ring-text">${pct}%</div>`}),
    h('div',{className:'ring-info'},h('div',{className:'ring-label'},'Cycle progress'),h('div',{className:'ring-sub'},'4 kettlebell + 2 cardio a week. Skipped sessions don’t count against you.')));
  left.appendChild(h('div',{className:'pad'},ring));
  left.appendChild(renderConsistency());
  right.appendChild(renderLifts());
  if(todayWeekIdx >= WEEKS-1) {
    const sec = section('Next cycle');
    const box = h('div',{className:'card'});
    box.appendChild(h('p',{className:'card-text'},'Start the next 12 weeks with the bells you have now. Your lift history carries over, so week 1 picks up where week 12 left off.'));
    if(state.cycleConfirm) {
      box.appendChild(h('div',{className:'btn-row'},h('button',{className:'btn-primary sm',style:{background:'var(--fill-blue)'},onClick:startNextCycle},`Confirm: start cycle ${store.settings.cycle+1}`),h('button',{className:'text-btn',onClick:()=>{state.cycleConfirm=false;render();}},'Cancel')));
    } else box.appendChild(h('button',{className:'btn-secondary',onClick:()=>{state.cycleConfirm=true;render();}},`Start cycle ${store.settings.cycle+1}`));
    sec.appendChild(box); right.appendChild(sec);
  }
}
function renderConsistency() {
  const sec = section('Consistency');
  const card = h('div',{className:'card'});
  const container = h('div',{className:'grid-wrap'});
  const labels = h('div',{className:'grid-labels'});
  const ABBR = { squat:'Sq', press:'Pr', hinge:'Hi', pull:'Pu', easy:'Ea', intervals:'In' };
  KINDS.forEach(k => labels.appendChild(h('div',{className:'grid-label',style:{color:ink(P.days[k].tone)}},ABBR[k])));
  labels.appendChild(h('div',{className:'grid-label',style:{color:ink('green')}},'Wa'));
  container.appendChild(labels);
  const grid = h('div',{className:'grid',style:{gridTemplateColumns:`repeat(${WEEKS}, 1fr)`}});
  let good = 0, streak = 0, walks = 0;
  for(let w=1; w<=WEEKS; w++) {
    const wk = buildWeek(w), cyc = store.settings.cycle, st = weekStats(w);
    const colEl = h('div',{className:`grid-col${w===todayWeekIdx+1?' now':''}`});
    KINDS.forEach(k => {
      const done = !!(getSession(sessionKey(cyc, w, k))||{}).done;
      const skipped = wk.plan[k]==='skip';
      const cell = h('div',{className:`cell${done?' done':''}${skipped?' skipped':''}`});
      if(done) cell.style.background = col(P.days[k].tone);
      colEl.appendChild(cell);
    });
    const wn = walksInWeek(w); walks += wn;
    colEl.appendChild(h('div',{className:`cell walk${wn?' done':''}`,style: wn?{background:tint('green', Math.min(100, 25 + wn*15))}:null,title:`${wn} walks`}, wn ? String(wn) : ''));
    if(st.good && w <= todayWeekIdx+1) good++;
    colEl.appendChild(h('div',{className:'grid-week'},String(w)));
    grid.appendChild(colEl);
  }
  for(let w=Math.min(WEEKS, todayWeekIdx); w>=1; w--) { if(weekStats(w).good) streak++; else break; }
  if(todayWeekIdx>=0 && todayWeekIdx<WEEKS && weekStats(todayWeekIdx+1).good) streak++;
  container.appendChild(grid);
  card.appendChild(container);
  const stats = h('div',{className:'stats'});
  [{num:cycleStats().done,label:'Sessions'},{num:streak,label:'Good-week streak'},{num:walks,label:'Walks'}].forEach(s => stats.appendChild(h('div',{className:'stat'},h('div',{className:`stat-num${s.num>0?' on':''}`},String(s.num)),h('div',{className:'stat-label'},s.label))));
  card.appendChild(stats);
  card.appendChild(h('p',{className:'field-note'},'A good week is everything you planned, with one miss allowed.'));
  sec.appendChild(card);
  return sec;
}
function renderLifts() {
  const units = store.settings.units;
  const sec = section('Your lifts');
  const list = h('div',{className:'list'});
  let any = false;
  const seen = new Set();
  LIFT_KINDS.forEach(kind => {
    allExercisesFor(kind).forEach(ex => {
      if(seen.has(ex.id) || ex.equip==='BW') return; seen.add(ex.id);
      const logs = exerciseLogs(ex.id).filter(l => l.sets.some(x => x.w!=null));
      if(!logs.length) return;
      any = true;
      const maxW = l => { const ws = l.sets.map(s=>s.w).filter(x=>x!=null); return ws.length?Math.max(...ws):null; };
      const fw = maxW(logs[0]), lw = maxW(logs[logs.length-1]);
      const delta = (fw!=null && lw!=null) ? lw-fw : null;
      const bestR = logs[logs.length-1].sets.map(s=>s.r).filter(x=>x!=null);
      list.appendChild(h('div',{className:'row'},dot(P.days[kind].tone),
        h('div',{className:'row-body'},h('div',{className:'row-title sm'},ex.name, ex.anchor?h('span',{className:'tag sm'},'Anchor'):null),h('div',{className:'row-sub'},`${logs.length} session${logs.length===1?'':'s'}`)),
        h('div',{className:'lift-val'},h('span',{className:'lift-now'},`${lw} ${units}`),bestR.length?h('span',{className:'lift-reps'},` × ${Math.max(...bestR)}`):null,
          h('div',{className:`lift-delta${delta>0?' up':''}`}, delta==null||logs.length<2 ? 'first log' : delta>0?`+${delta} ${units}`:delta<0?`${delta} ${units}`:'holding'))));
    });
  });
  if(!any) list.appendChild(h('div',{className:'empty'},'Log your bells in a session and your progress shows up here.'));
  sec.appendChild(list);
  return sec;
}
function startNextCycle() {
  const endOfCycle = addDays(startDate(), WEEKS*7);
  const t = new Date();
  store.settings.startDate = iso(t >= endOfCycle ? mondayOf(t) : endOfCycle);
  store.settings.cycle += 1;
  saveStore();
  state.cycleConfirm = false; state.week = 0; state.screen = null; state.tab = 'today';
  computeToday();
  render();
}

/* ---------------- Settings screen ---------------- */
function renderSettingsScreen(app) {
  const s = store.settings;
  app.appendChild(pushedHeader('Settings', null, { back: state.screen.back ? 'session' : 'Today' }));
  const [left, right] = pages(app);

  const sched = section('Usual week');
  const c1 = h('div',{className:'card'});
  KINDS.forEach(k => {
    const def = P.days[k], v = s.days[k];
    const row = h('div',{className:'edit-row'});
    row.appendChild(h('div',{className:'edit-head'},dot(def.tone,'lg'),h('span',{className:'edit-name'},def.name),h('span',{className:'edit-where'}, v==null ? 'Off' : DOW[v])));
    const seg = h('div',{className:'seg7'});
    for(let d=0; d<7; d++) {
      const sel = v===d, other = KINDS.find(o => o!==k && s.days[o]===d);
      const b = h('button',{className:`seg${sel?' on':''}${other?' taken':''}`,'aria-label':`${DOW[d]}${other?' ('+P.days[other].name+')':''}`,onClick:()=>{
        // Taking a day another session uses swaps them.
        if(other) s.days[other] = v ?? null;
        s.days[k] = d; saveStore(); render();
      }},DOW1[d]);
      if(sel) b.style.background = fill(def.tone);
      else if(other) b.appendChild(h('span',{className:'seg-dot',style:{background:col(P.days[other].tone)}}));
      seg.appendChild(b);
    }
    row.appendChild(seg);
    c1.appendChild(row);
  });
  c1.appendChild(h('p',{className:'field-note'},'The default for every week. Any single week can still be rearranged from Today or Plan. Tapping a taken day swaps the two.'));
  sched.appendChild(c1); left.appendChild(sched);

  const kb = section('Your kettlebells');
  if(state.screen && state.screen.focus==='bells') { kb.id = 'bells-section'; setTimeout(() => { const el = document.getElementById('bells-section'); if(el) el.scrollIntoView({ block:'start' }); }, 80); state.screen.focus = null; }
  const ck = h('div',{className:'card'});
  // Tap the bells you own. Kettlebells come in standard sizes, either in kg steps or in 5 lb steps.
  const toUnits = (v, from) => from===s.units ? v : from==='kg' ? Math.floor(v*2.2046+0.4) : Math.round(v/2.2046*2)/2;
  const SIZES = { kg:[4,6,8,10,12,14,16,18,20,24,28,32], lb:[5,10,15,20,25,30,35,40,45,50,55,60,70] };
  // Reopen in the marking you last chose; older saves are read from the bells themselves.
  state.bellSet ||= s.bellSet || (s.bells.length && s.bells.every(b => SIZES.kg.some(k => toUnits(k,'kg')===b)) ? 'kg' : s.units);
  const setBells = list => { s.bells = [...new Set(list.map(Number).filter(n => n > 0))].sort((a,b)=>a-b); saveStore(); render(); };
  const toggle = v => setBells(s.bells.includes(v) ? s.bells.filter(b => b!==v) : [...s.bells, v]);
  ck.appendChild(h('div',{className:'field-label'},'Your bells are marked in'));
  ck.appendChild(segmented(['kg','lb'], state.bellSet, v => { state.bellSet = s.bellSet = v; saveStore(); render(); }, v => v==='kg' ? 'kg (8, 12, 16…)' : 'lb (15, 25, 35…)'));
  ck.appendChild(h('div',{className:'field-label'},'Tap each one you own'));
  const grid = h('div',{className:'bell-grid'});
  const shown = new Set();
  SIZES[state.bellSet].forEach(sz => {
    const v = toUnits(sz, state.bellSet), on = s.bells.includes(v);
    shown.add(v);
    const other = state.bellSet==='kg' ? `${Math.floor(sz*2.2046+0.4)} lb` : `${Math.round(sz/2.2046*2)/2} kg`;
    grid.appendChild(h('button',{className:`bell-chip${on?' on':''}`,'aria-pressed':String(on),onClick:()=>toggle(v)},
      h('span',{className:'bell-main'},`${sz} ${state.bellSet}`), h('span',{className:'bell-sub'},other)));
  });
  ck.appendChild(grid);
  const extra = s.bells.filter(b => !shown.has(b));
  if(extra.length) ck.appendChild(h('div',{className:'bell-extra'}, h('span',{className:'field-note'},'Also:'),
    ...extra.map(b => h('button',{className:'bell-chip on sm','aria-label':`Remove ${b} ${s.units}`,onClick:()=>toggle(b)}, `${b} ${s.units} ×`))));
  const addIn = h('input',{className:'date-in bell-add-in',type:'number',inputmode:'decimal',min:'1',step:'any',id:'bell-add',placeholder:`Other weight (${s.units})`});
  const add = () => { const v = Number(addIn.value); if(v > 0) setBells([...s.bells, v]); };
  addIn.addEventListener('keydown', e => { if(e.key==='Enter') add(); });
  ck.appendChild(h('div',{className:'bell-add'}, addIn, h('button',{className:'btn-secondary sm',onClick:add},'Add')));
  ck.appendChild(h('p',{className:'field-note'}, s.bells.length ? `One of each is enough. When it’s time to move up, the app suggests your next one: ${s.bells.map(b=>`${b} ${s.units}`).join(' → ')}.` : `One of each is enough. Until you pick some, “move up” just adds ${unitStep()} ${s.units}.`));
  kb.appendChild(ck); left.appendChild(kb);

  const rem = section('Reminders');
  const cr = h('div',{className:'card'});
  const r = reminderState();
  if(!REMINDER_SERVER) {
    cr.appendChild(h('div',{className:'opt-title'},'Not set up yet'));
    cr.appendChild(h('p',{className:'field-note'},'Get a morning heads-up on training days, and a nudge if the session isn’t done by evening. It needs the small reminder service in server/reminders to be deployed first; then its address goes in js/config.js.'));
  } else {
    const anyOn = r.am.on || r.pm.on;
    cr.appendChild(h('div',{className:'rem-row'},
      h('div',{className:'rem-text'},
        h('div',{className:'opt-title'}, r.on ? 'Reminders on' : 'Reminders off'),
        h('div',{className:'opt-hint'}, r.on ? (anyOn ? 'Training days only. Rest days stay quiet.' : 'Both reminders are switched off below.') : 'A morning heads-up and an evening nudge on training days.')),
      h('button',{className: r.on ? 'btn-secondary sm' : 'btn-primary sm', style: r.on ? null : {background:'var(--fill-blue)'}, onClick: r.on ? disableReminders : enableReminders}, r.on ? 'Turn off' : 'Turn on')));
    const remLine = (key, title, hint) => {
      const o = r[key];
      const tIn = h('input',{className:'date-in rem-time',type:'time',id:`remind-${key}`,value:o.time,disabled:!o.on});
      tIn.addEventListener('change',()=>{ if(!tIn.value) return; o.time = tIn.value; saveStore(); render(); });
      const sw = h('button',{className:`rem-switch${o.on?' on':''}`,role:'switch','aria-checked':String(o.on),'aria-label':title,onClick:()=>{ o.on = !o.on; saveStore(); render(); }}, h('span'));
      return h('div',{className:'rem-line'}, sw, h('div',{className:'rem-text'}, h('div',{className:'opt-title'},title), h('div',{className:'opt-hint'},hint)), tIn);
    };
    cr.appendChild(remLine('am','Morning heads-up','What’s in store today.'));
    cr.appendChild(remLine('pm','Not done yet','Only if you haven’t trained yet.'));
    if(r.on) cr.appendChild(h('div',{className:'btn-row'},h('button',{className:'text-btn',onClick:testReminder},'Send a test notification'), r.testSent ? h('span',{className:'field-note ok'},'Sent — check your phone') : null));
    cr.appendChild(h('p',{className:'field-note'}, isIOS() ? 'iPhone: works from the Home Screen app (iOS 16.4 or later).' : 'Works in Chrome, Edge, Firefox and Safari.'));
  }
  if(r.error) cr.appendChild(h('p',{className:'field-note err'}, r.error));
  rem.appendChild(cr); right.appendChild(rem);

  const pref = section('Preferences');
  const c2 = h('div',{className:'card'});
  c2.appendChild(h('div',{className:'field-label'},'Units'));
  c2.appendChild(segmented(['lb','kg'], s.units, v => { s.units=v; saveStore(); render(); }));
  c2.appendChild(h('div',{className:'field-label'},'Appearance'));
  c2.appendChild(segmented(['system','light','dark'], s.theme, v => { s.theme=v; saveStore(); applyTheme(); render(); }, v => v[0].toUpperCase()+v.slice(1)));
  pref.appendChild(c2); right.appendChild(pref);

  const cyc = section('Cycle');
  const c3 = h('div',{className:'card'});
  const dateIn = h('input',{className:'date-in',type:'date',id:'start-date',value:s.startDate});
  dateIn.addEventListener('change',()=>{ if(!dateIn.value) return; s.startDate = iso(mondayOf(parseISO(dateIn.value))); saveStore(); computeToday(); state.week = (todayWeekIdx>=0&&todayWeekIdx<WEEKS)?todayWeekIdx:0; render(); });
  c3.appendChild(h('div',{className:'date-row'}, h('div',null, h('label',{for:'start-date'},`Cycle ${s.cycle} starts`), h('div',{className:'opt-hint'},'Mondays only')), dateIn));
  cyc.appendChild(c3); right.appendChild(cyc);

  const bk = section('Backup'), cb = h('div',{className:'card',id:'backup-card'});
  if(state.restore) {
    const b = state.restore, here = finishedIn(store);
    cb.appendChild(h('div',{className:'opt-title'},'Replace what’s on this phone?'));
    cb.appendChild(h('p',{className:'field-note'},`The backup${b.at ? ` from ${fmt(b.at)}` : ''} has ${plural(b.done, 'finished session')}. This phone has ${here}.`));
    cb.appendChild(h('div',{className:'btn-row backup-row'},
      h('button',{className:'btn-primary sm',style:{background:'var(--fill-blue)'},onClick:()=>restoreBackup(b)},'Replace'),
      h('button',{className:'text-btn',onClick:()=>{ state.restore = null; render(); }},'Cancel')));
  } else {
    const last = store.backup, since = last ? Math.max(0, finishedIn(store) - last.done) : 0;
    cb.appendChild(h('div',{className:'opt-title'}, last ? `Last backup ${fmt(parseISO(last.at))}` : 'Not backed up yet'));
    cb.appendChild(h('div',{className:'opt-hint'}, last ? (since ? `${plural(since, 'session')} finished since then.` : 'Up to date with your finished sessions.') : 'Your history is only on this phone.'));
    const pick = h('input',{type:'file',id:'restore-file',accept:'.json,application/json',hidden:true});
    pick.addEventListener('change', async () => {
      const f = pick.files[0]; if(!f) return;
      state.dataMsg = null; state.undoRestore = null;
      try { state.restore = parseBackup(await f.text()); } catch(e) { state.dataMsg = { text:e.message }; }
      render();
    });
    cb.appendChild(h('button',{className:'btn-primary backup-btn',style:{background:'var(--fill-blue)'},onClick:backUp},'Back up to iCloud'));
    cb.appendChild(h('button',{className:'btn-secondary backup-btn',onClick:()=>pick.click()},'Restore from backup'));
    cb.appendChild(pick);
    if(state.dataMsg) cb.appendChild(h('p',{className:`field-note${state.dataMsg.ok?'':' err'}`,role:'status'}, state.dataMsg.text));
    if(state.undoRestore) cb.appendChild(h('button',{className:'text-btn',onClick:()=>{ const u = state.undoRestore; state.undoRestore = null; useStore(u); state.dataMsg = { ok:true, text:'Put back what was here before.' }; render(); }},'Undo restore'));
    cb.appendChild(h('p',{className:'field-note'},'To back up, choose Save to Files, then iCloud Drive. To restore, pick the newest Speck Trainer file.'));
  }
  bk.appendChild(cb); right.appendChild(bk);

  const data = section('Data');
  const c4 = h('div',{className:'card'});
  if(state.resetConfirm) {
    c4.appendChild(h('div',{className:'btn-row'},h('button',{className:'btn-primary sm',style:{background:'var(--fill-red)'},onClick:()=>{localStorage.removeItem(STORE_KEY);store=loadStore();applyTheme();state.resetConfirm=false;computeToday();render();}},'Erase everything'),h('button',{className:'text-btn',onClick:()=>{state.resetConfirm=false;render();}},'Cancel')));
  } else c4.appendChild(h('button',{className:'text-btn danger',onClick:()=>{state.resetConfirm=true;render();}},'Reset all progress'));
  c4.appendChild(h('p',{className:'field-note'},'Erases your workouts, walks and settings on this phone. Back up first if you might want them again.'));
  data.appendChild(c4); right.appendChild(data);
}
function segmented(opts, val, onPick, labelOf) {
  const seg = h('div',{className:'segmented'});
  opts.forEach(o => seg.appendChild(h('button',{className:`segmented-btn${val===o?' on':''}`,onClick:()=>onPick(o)}, labelOf ? labelOf(o) : o)));
  return seg;
}

/* ---------------- Session screen ---------------- */
function renderSession(app) {
  const wNum = state.screen.week, di = state.screen.di;
  const wk = buildWeek(wNum), day = wk.days[di], def = day.def, block = wk.block;
  const sess = getSession(day.key)||{};
  const units = store.settings.units;
  const lift = isLiftKind(day.kind);
  const isDone = !!sess.done;

  app.appendChild(pushedHeader(def.name, `${day.dowName}, ${day.date}${lift?` · ${setsLabel(wNum)} · rest ${block.rest}`:''}`, {
    back: state.screen.from==='plan' ? `Week ${wNum}` : 'Today', color: ink(def.tone),
    trailing: lift ? h('button',{className:'icon-btn glass','aria-label':'Start rest timer',onClick:()=>startTimer(restSeconds(wNum))},icon('timer',24)) : null }));

  const body = h('div',{className:`pad session${lift ? '' : ' split'}`});
  // Side by side, the left page follows the workout while the right page scrolls.
  const now = lift && isWide() ? h('div',{className:'page now'}) : null;
  if(lift) renderLiftSession(body, wk, day, sess, units, now);
  else if(isCardioKind(day.kind)) renderCardioSession(body, wk, day, sess);
  else body.appendChild(h('div',{className:'card'},h('p',{className:'card-text'},def.note)));

  const notes = h('div',{className:'card notes'});
  const ta = h('textarea',{className:'notes-input',id:`note-${day.key}`,placeholder: lift ? 'Notes: how it felt, which bells, what to change next time' : 'Notes: what you did, how it felt'});
  ta.value = sess.note || '';
  ta.addEventListener('input',()=>{ if(noteTimer) clearTimeout(noteTimer); pendingNote = () => setNote(day.key, ta.value); noteTimer = setTimeout(()=>{ flushNote(); const sv = notes.querySelector('.notes-saved'); if(sv) { sv.textContent='Saved'; setTimeout(()=>{ sv.textContent=''; },1500); } },500); });
  notes.appendChild(ta); notes.appendChild(h('div',{className:'notes-saved'},''));
  body.appendChild(notes);

  body.appendChild(h('button',{className:`btn-primary${isDone?' quiet':''}`,style: isDone?null:{background:fill(def.tone)},onClick:()=>{ if(!isDone&&navigator.vibrate)navigator.vibrate(30); setDone(day.key,!isDone); if(!isDone) closeScreen(); else render(); }}, isDone ? 'Completed · tap to undo' : (day.kind==='rest' ? 'Log a walk' : 'Complete session')));
  if(now) app.appendChild(h('div',{className:'pages follow'}, now, h('div',{className:'page'}, body)));
  else app.appendChild(body);
}

function renderLiftSession(body, wk, day, sess, units, now) {
  const def = day.def, wNum = wk.week, tone = def.tone;
  const sets = setsFor(wNum);
  const est = estimateMinutes(day.kind, wNum, sess);
  const exs = exercisesFor(day.kind, wNum, sess);
  const prog = sessionProgress(day.kind, wNum, sess);

  const plan = h('div',{className:'time-plan'});
  [{l:'Warm-up',m:est.warm,t:'gray'},{l:'Supersets',m:est.lift,t:tone},...(est.core?[{l:'Core',m:est.core,t:'purple'}]:[])]
    .forEach(s => plan.appendChild(h('div',{className:'time-seg',style:{flex:Math.max(s.m,6),background:tint(s.t,16),color:ink(s.t)}},h('span',{className:'time-seg-l'},s.l),h('span',{className:'time-seg-m'},`${s.m}m`))));
  body.appendChild(plan);
  const amrap = amrapFor(wNum), pairNames = [...new Set(exs.map(e=>e.pair))];
  body.appendChild(h('p',{className:'field-note how'},`Do A1 then A2, rest ${wk.block.rest}, repeat for ${sets} rounds. Then ${pairNames.slice(1).join(', then ')}.${amrap ? ' Round 3 is your max set: same bell, as many good reps as you can. Stop at the first rep that looks different.' : ''} Short on time? Stop after the A pair. It still counts.`));

  const top = h('div',{className:'toprow'});
  top.appendChild(h('span',{className:'toprow-prog'},`${prog.done}/${prog.total} sets`));
  top.appendChild(h('button',{className:'text-btn',onClick:()=>{
    exs.forEach(ex => { const sg = suggestNext(ex, lastLog(day.kind, ex.id, store.settings.cycle, wNum), wNum); const s = touchSession(day.key); if(!s.sets) s.sets={}; if(!s.sets[ex.id]) s.sets[ex.id]=[]; for(let si=0; si<sets; si++) { const cur = s.sets[ex.id][si]||{}; if(cur.w==null && sg.weight!=null) cur.w = sg.weight; if(cur.r==null) cur.r = sg.reps[si]; cur.done = true; s.sets[ex.id][si]=cur; } });
    saveStore(); if(navigator.vibrate) navigator.vibrate(20); render();
  }},'Log all as planned'));
  body.appendChild(top);

  // Without bells in Settings the weight is a typed number; point to the quicker dropdown.
  if(!store.settings.bells.length && exs.some(e => e.equip!=='BW')) body.appendChild(h('div',{className:'card bell-tip'},
    h('div',{className:'bell-tip-text'}, h('div',{className:'opt-title'},'Pick your kettlebells'), h('div',{className:'opt-hint'},'Tap the bells you own once, and each set’s weight becomes a quick dropdown of just those.')),
    h('button',{className:'btn-secondary sm',onClick:()=>{ state.bellSet = null; openScreen({type:'settings', focus:'bells', back: state.screen}); }},'Pick bells')));

  // Warm-up
  if(state.warmupOpen===null) state.warmupOpen = liftSessionsDone() < 2;
  const wu = h('div',{className:'card'});
  wu.appendChild(h('button',{className:'card-fold',onClick:()=>{state.warmupOpen=!state.warmupOpen;render();}},h('span',{className:'card-title'},`Warm-up · ${P.meta.warmupMinutes} min`),h('span',{className:`arrow${state.warmupOpen?' open':''}`},icon('chev',18))));
  if(state.warmupOpen) {
    const l = h('div',{className:'mini-list'});
    P.warmup.forEach(x => {
      // "first" stands for today's first exercise, done with a light bell.
      const id = x.id==='first' ? exs[0].id : x.id, name = x.id==='first' ? `${exs[0].name}, light bell` : x.name;
      const fig = id ? MOVES.figure(id, 'gray', { units, small:true }) : null;
      l.appendChild(h('div',{className:'mini-row core-row'}, fig ? h('div',{className:'mv-thumb'},fig) : null,
        h('div',{className:'core-text'},h('div',{className:'mini-top'},h('span',{className:'mini-name'},name),h('span',{className:'mini-dur'},x.dur)),x.note?h('div',{className:'mini-note'},x.note):null)));
    });
    wu.appendChild(l); }
  body.appendChild(wu);

  // Find the next set to do (first not-done set, in order)
  // Superset order: A1 set 1, A2 set 1, A1 set 2 ... then the B pair.
  let nextSet = null;
  const pairs = [...new Set(exs.map(e=>e.pair))];
  pairs.forEach(p => { if(nextSet) return; for(let si=0; si<sets && !nextSet; si++) exs.forEach((ex, i) => { if(nextSet || ex.pair!==p) return; const arr = (sess.sets && sess.sets[ex.id]) || []; if(!(arr[si] && arr[si].done)) nextSet = { i, si }; }); });

  const allDone = !nextSet;
  const focus = now ? (exs.find(e => e.id===state.focusEx) || exs[nextSet ? nextSet.i : exs.length-1]) : null;
  exs.forEach((ex, i) => {
    const reps = repsFor(ex, wNum);
    const last = lastLog(day.kind, ex.id, store.settings.cycle, wNum);
    const sg = suggestNext(ex, last, wNum);
    const logged = (sess.sets && sess.sets[ex.id]) || [];
    const doneCount = logged.filter(x=>x&&x.done).length;
    const open = now ? false : state.exOpen[ex.id] !== undefined ? state.exOpen[ex.id] : exerciseLogs(ex.id).filter(l=>l.week!==wNum||l.cycle!==store.settings.cycle).length < 2;
    const bw = ex.equip==='BW';
    const pairStart = i===0 || exs[i-1].pair!==ex.pair;
    if(pairStart) body.appendChild(h('div',{className:'pair-head'},`Superset ${ex.pair}`,h('span',{className:'pair-sub'},`${sets} rounds · rest ${wk.block.rest} after each round`)));
    const card = h('div',{className:`card ex${doneCount>=sets?' all-done':''}${open?' open':''}${focus===ex?' focus':''}`,'data-ex':ex.id});
    if(focus===ex) card.style.setProperty('--focus', col(tone));
    card.appendChild(h('button',{className:'ex-head',onClick:()=>{ if(now) state.focusEx = ex.id; else state.exOpen[ex.id]=!open; render(); }},
      h('span',{className:'ex-num',style:{background:fill(tone)}},ex.label),
      h('span',{className:'ex-name'},ex.name, ex.anchor ? h('span',{className:'tag sm'},'Anchor') : null, ex.newThisBlock ? h('span',{className:'tag sm tint'},'New') : null, ex.swapped ? h('span',{className:'tag sm warn'},'Swapped') : null),
      h('span',{className:'ex-target'},`${setsLabel(wNum, reps)}${ex.perSide?' /side':''}`),
      h('span',{className:`arrow${open?' open':''}`},icon('chev',16))));
    card.appendChild(h('div',{className:`ex-line ${sg.kind}`},
      h('span',{className:'ex-last'}, last ? (bw ? `Last ${last.sets.map(x=>x.r!=null?x.r:'–').join(', ')} reps` : `Last ${fmtSets(last.sets, units).replace(' '+units,'')}`) : 'First time'),
      h('span',{className:'ex-now'}, sg.weight!=null ? `${sg.weight} ${units} × ${repsText(sg)}` : bw ? `${repsText(sg)} reps` : `${repsText(sg)} reps · find a bell`)));
    if(open || focus===ex) {
      const det = h('div',{className:'ex-details'});
      const fig = MOVES.figure(ex.id, tone, { units });
      if(fig) det.appendChild(h('div',{className:'mv-box'}, fig));
      det.appendChild(h('p',{className:'ex-cue'},ex.cue));
      if(ex.spine) det.appendChild(h('p',{className:'ex-spine'},ex.spine));
      det.appendChild(h('p',{className:'ex-hint'},sg.text));
      det.appendChild(h('div',{className:'ex-alt-row'},h('span',{className:'ex-alt'}, ex.swapped ? `Swapped in for ${ex.altName}` : `Alternative: ${ex.altName}`),h('button',{className:'btn-secondary sm',onClick:(e)=>{ e.stopPropagation(); setSwap(day.key, ex.slot, !ex.swapped); render(); }},icon('swap',16), ex.swapped ? 'Undo' : 'Swap')));
      if(!now) card.appendChild(det);
      else {
        const upNext = nextSet && nextSet.i===i;
        const lead = allDone ? 'All sets done' : upNext ? `Up next · ${amrap && nextSet.si===sets-1 ? 'max set' : `set ${nextSet.si+1} of ${sets}`}` : `${doneCount} of ${sets} sets done`;
        now.appendChild(h('div',{className:'card now-card'},
          h('div',{className:'eyebrow',style:{color:ink(tone)}}, lead), h('div',{className:'now-name'}, `${ex.label} · ${ex.name}`), det));
      }
    }
    const grid = h('div',{className:'sets'});
    for(let si=0; si<sets; si++) {
      const cur = logged[si] || {};
      const isNext = nextSet && nextSet.i===i && nextSet.si===si;
      const row = h('div',{className:`set${cur.done?' done':''}${isNext?' next':''}${bw?' bw':''}`});
      const isMax = amrap && si===sets-1;
      row.appendChild(h('span',{className:`set-n${isMax?' max':''}`}, isMax ? 'MAX' : String(si+1)));
      // With bells picked in Settings, the weight is a choice of those bells; otherwise type it.
      const owned = store.settings.bells;
      let wIn;
      if(owned.length) {
        const opts = [...new Set([...owned, ...(cur.w!=null ? [cur.w] : [])])].sort((a,b)=>a-b);
        // Same bell for every set: an earlier set's bell carries down, else the suggestion.
        const earlier = logged.slice(0, si).map(x => x && x.w).filter(w => w!=null).pop();
        const pre = cur.w ?? earlier ?? (opts.includes(sg.weight) ? sg.weight : null);
        wIn = h('select',{className:`set-in set-sel${cur.w==null?' sug':''}`,id:`${day.key}-${ex.id}-${si}-w`,'aria-label':`Set ${si+1} weight`},
          h('option',{value:''},'–'), ...opts.map(b => h('option',{value:String(b)}, String(b))));
        wIn.value = pre!=null ? String(pre) : '';
        wIn.addEventListener('change',()=>{
          wIn.classList.remove('sug'); setSetField(day.key, ex.id, si, 'w', wIn.value); scheduleNextPlan();
          for(let k=si+1; k<sets; k++) { // carry the pick down to later sets not logged yet
            const el = document.getElementById(`${day.key}-${ex.id}-${k}-w`);
            if(el && el.classList.contains('sug') && !(logged[k]||{}).done && [...el.options].some(o => o.value===wIn.value)) el.value = wIn.value;
          }
        });
      } else {
        wIn = h('input',{className:'set-in',id:`${day.key}-${ex.id}-${si}-w`,type:'number',inputmode:'decimal',step:'0.5',min:'0','aria-label':`Set ${si+1} weight`,placeholder: sg.weight!=null ? String(sg.weight) : '–'});
        if(cur.w!=null) wIn.value = cur.w;
        wIn.addEventListener('input',()=>{ setSetField(day.key, ex.id, si, 'w', wIn.value); scheduleNextPlan(); });
      }
      const rIn = h('input',{className:'set-in',id:`${day.key}-${ex.id}-${si}-r`,type:'number',inputmode:'numeric',step:'1',min:'0','aria-label':`Set ${si+1} reps`,placeholder: amrap && si===sets-1 ? `${sg.reps[si]}+` : String(sg.reps[si])});
      if(cur.r!=null) rIn.value = cur.r;
      rIn.addEventListener('input',()=>{ setSetField(day.key, ex.id, si, 'r', rIn.value); scheduleNextPlan(); });
      // Rest comes after the last move of a superset round, not between the two moves.
      const endsRound = i===exs.length-1 || exs[i+1].pair!==ex.pair;
      const isLastSet = (i===exs.length-1 && si===sets-1);
      const chk = h('button',{className:`set-check${cur.done?' done':''}`,'aria-label':cur.done?'Mark set not done':'Mark set done',onClick:(e)=>{
        e.stopPropagation();
        const s = touchSession(day.key); if(!s.sets) s.sets={}; if(!s.sets[ex.id]) s.sets[ex.id]=[];
        const c = s.sets[ex.id][si] || {};
        if(c.done) { c.done = false; s.sets[ex.id][si]=c; saveStore(); render(); return; }
        if(!bw) { if(wIn.value!=='') c.w = Number(wIn.value); else if(c.w==null && sg.weight!=null) c.w = sg.weight; }
        if(rIn.value!=='') c.r = Number(rIn.value); else if(c.r==null) c.r = sg.reps[si];
        c.done = true; s.sets[ex.id][si]=c; state.focusEx = null; saveStore();
        if(navigator.vibrate) navigator.vibrate(20);
        if(endsRound && !isLastSet) startTimer(restSeconds(wNum));
        render();
      }}, icon('check',18));
      if(isNext) chk.style.boxShadow = `0 0 0 2px ${col(tone)}`;
      if(!bw) row.appendChild(h('label',{className:'set-field'},wIn,h('span',{className:'set-unit'},units)));
      row.appendChild(h('label',{className:'set-field'},rIn,h('span',{className:'set-unit'},'reps')));
      row.appendChild(chk);
      grid.appendChild(row);
    }
    card.appendChild(grid);
    body.appendChild(card);
  });

  // Core (leg days)
  if(hasCore(day.kind)) {
  const core = h('div',{className:`card${sess.coreDone?' checked':''}`});
  core.appendChild(h('div',{className:'card-fold static'},h('span',{className:'card-title'},`Core finisher · ${P.meta.coreMinutes} min`),h('button',{className:`set-check${sess.coreDone?' done':''}`,'aria-label':'Core done',onClick:()=>{const s=touchSession(day.key); s.coreDone=!s.coreDone; saveStore(); render();}},icon('check',18))));
  const cl = h('div',{className:'mini-list'});
  coreFor(day.kind, wNum).forEach(c => { const fig = MOVES.figure(c.id, 'purple', { units, small:true }); cl.appendChild(h('div',{className:'mini-row core-row'}, fig ? h('div',{className:'mv-thumb'},fig) : null, h('div',{className:'core-text'},h('div',{className:'mini-top'},h('span',{className:'mini-name'},c.name),h('span',{className:'mini-dur'},c.target)),h('div',{className:'mini-note'},c.cue)))); });
  core.appendChild(cl);
  body.appendChild(core);
  }

  const nextBox = h('div',{className:'card next-plan',id:'next-plan'});
  body.appendChild(nextBox);
  renderNextPlan(nextBox, wk, day, units);
}
function scheduleNextPlan() {
  if(nextPlanTimer) clearTimeout(nextPlanTimer);
  nextPlanTimer = setTimeout(()=>{ const box = document.getElementById('next-plan'); if(!box || !state.nextPlanCtx) return; renderNextPlan(box, state.nextPlanCtx.wk, state.nextPlanCtx.day, store.settings.units); }, 400);
}
function renderNextPlan(box, wk, day, units) {
  state.nextPlanCtx = { wk, day };
  box.innerHTML = '';
  const def = day.def, wNum = wk.week, nextW = wNum + 1, isLast = nextW > WEEKS;
  const targetW = isLast ? 1 : nextW, nextBlock = getBlock(targetW);
  const sess = getSession(day.key) || {};
  box.appendChild(h('div',{className:'card-title'},`Next ${def.name} · ${isLast ? 'next cycle, week 1' : 'week '+nextW} · ${nextBlock.name}`));
  const nextExs = exercisesFor(day.kind, targetW, null), todayExs = exercisesFor(day.kind, wNum, sess);
  const rows = []; let any = false;
  nextExs.forEach((ex, i) => {
    const same = todayExs[i] && todayExs[i].id === ex.id;
    const src = same && sess.sets && hasLog(sess.sets[ex.id]) ? { cycle:store.settings.cycle, week:wNum, amrap:amrapFor(wNum), sets:sess.sets[ex.id].filter(x=>x&&(x.w!=null||x.r!=null)) } : lastLog(day.kind, ex.id, store.settings.cycle + (isLast?1:0), targetW);
    if(src) any = true;
    const sg = suggestNext(ex, src, targetW);
    rows.push(h('div',{className:'mini-row'},h('span',{className:'mini-name'},h('span',{className:`sg-dot ${sg.kind}`}),ex.name, (todayExs[i] && todayExs[i].id!==ex.id) ? h('span',{className:'tag sm tint'},'New') : null),h('span',{className:`mini-dur sg-${sg.kind}`}, sg.kind==='new' ? 'find weight' : fmtSuggest(sg, units))));
  });
  if(!any) box.appendChild(h('p',{className:'field-note'},'Log weights and reps above and next week’s targets appear here as you type.'));
  else {
    const l = h('div',{className:'mini-list'}); rows.forEach(r => l.appendChild(r)); box.appendChild(l);
    box.appendChild(h('div',{className:'legend'},[['up','weight up'],['add','+1 rep'],['hold','hold'],['down','lighter']].map(([k,t]) => h('span',{className:'legend-item'},h('span',{className:`sg-dot ${k}`}),t))));
  }
}
function renderCardioSession(body, wk, day, sess) {
  const def = day.def, pick = cardioPickFor(day.kind, wk.week);
  const card = h('div',{className:'card'});
  card.appendChild(h('div',{className:'card-title'},`Pick one · ${P.meta.sessionMinutes} min total`));
  card.appendChild(h('p',{className:'field-note'}, def.intensity==='hard'
    ? 'Hard efforts in Zone 3-4, easy recoveries. You should finish tired but not wrecked.'
    : 'Zone 2: you could hold a conversation the whole time. Easy is the point.'));
  const l = h('div',{className:'mini-list'});
  def.options.forEach(o => {
    const sel = sess.choice === o.id;
    l.appendChild(h('button',{className:`opt${sel?' selected':''}`,onClick:()=>{ setChoice(day.key, sel?null:o.id); render(); }},
      h('span',{className:`radio${sel?' on':''}`,style: sel?{background:col(def.tone),borderColor:col(def.tone)}:null}, sel?icon('check',14):null),
      h('div',{className:'opt-body'},h('div',{className:'opt-title'},o.name,o.id===pick.id?h('span',{className:'tag sm tint'},'This week'):null,h('span',{className:'opt-dur'},o.dur)),h('div',{className:'opt-hint'},o.note))));
  });
  card.appendChild(l); body.appendChild(card);
  const cd = h('div',{className:'card'});
  cd.appendChild(h('div',{className:'card-title'},`Finish · ${def.cooldown.dur}`));
  cd.appendChild(h('div',{className:'tm-title'},def.cooldown.name));
  cd.appendChild(h('p',{className:'card-text'},def.cooldown.note));
  body.appendChild(cd);
}

/* ---------------- Boot ---------------- */
function computeToday() {
  today = new Date();
  const daysSinceStart = daysBetween(startDate(), new Date(today.getFullYear(),today.getMonth(),today.getDate()));
  todayWeekIdx = Math.floor(daysSinceStart / 7);
  todayDowIdx = ((daysSinceStart % 7) + 7) % 7;
}
async function boot() {
  try { P = await fetch('data/program.json?v=20').then(r => r.json()); }
  catch(e) { document.getElementById('app').textContent = 'Failed to load the program. Please reload.'; return; }
  WEEKS = P.meta.weeks;
  store = loadStore(); saveStore(); applyTheme();
  state = { tab:'today', screen:null, sheet:null, week:0, exOpen:{}, warmupOpen:null, groupOpen:{}, resetConfirm:false, cycleConfirm:false, lastViewKey:null, nextPlanCtx:null };
  computeToday();
  if(todayWeekIdx>=0 && todayWeekIdx<WEEKS) state.week = todayWeekIdx; else if(todayWeekIdx>=WEEKS) state.week = WEEKS-1;
  if(!document.getElementById('rest-timer')) document.body.appendChild(h('div',{id:'rest-timer',className:'rest-timer',role:'status'}));

  // Swipe between weeks on the Plan tab (ignore swipes starting on inputs)
  let tx=0, ty=0, onInput=false;
  const app = document.getElementById('app');
  app.addEventListener('touchstart', e=>{ tx=e.touches[0].clientX; ty=e.touches[0].clientY; onInput = ['INPUT','TEXTAREA'].includes(e.target.tagName); },{passive:true});
  app.addEventListener('touchend', e=>{
    if(onInput || state.screen || state.sheet || state.tab!=='plan') return;
    const dx=e.changedTouches[0].clientX-tx, dy=e.changedTouches[0].clientY-ty;
    if(Math.abs(dx)>60 && Math.abs(dx)>Math.abs(dy)*1.5){ if(dx<0 && state.week<WEEKS-1){state.week++;render();} else if(dx>0 && state.week>0){state.week--;render();} }
  },{passive:true});
  window.addEventListener('keydown', e => { if(e.key==='Escape' && state.sheet) closeSheet(); });

  render();
  if('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').then(() => { if(reminderState().on) syncReminders(); }).catch(()=>{});
}
boot();
