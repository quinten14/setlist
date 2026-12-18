'use strict';
/* Setlist: ChatGPT plans it, you lift it.
   All data lives in localStorage on this device. No accounts, no API keys. */

const DB_BASE = 'https://cdn.jsdelivr.net/gh/yuhonas/free-exercise-db@main/';
const DB_URL = DB_BASE + 'dist/exercises.json';
const STORE_KEY = 'setlist.v1';
const DAY_TYPES = ['Push', 'Pull', 'Legs', 'Upper', 'Lower', 'Full body', 'Arms', 'Custom'];
const PLATES = [25, 20, 15, 10, 5, 2.5, 1.25];
const PLATE_STYLE = {
  25: { c: '#D8352A', h: 60 }, 20: { c: '#2F6BD3', h: 60 }, 15: { c: '#EDBF33', h: 54 },
  10: { c: '#3D9C50', h: 48 }, 5: { c: '#E7E5DF', h: 38 }, 2.5: { c: '#D8352A', h: 30 }, 1.25: { c: '#B9BCC2', h: 26 },
};

/* ================= State ================= */
const defaultState = () => ({
  profile: { about: '', defaultRest: 90, bar: 20, increment: 2.5, sound: true, timerSecs: 30 },
  timer: null,
  sessions: [],
  active: null,
  draft: { type: 'Push', custom: '', extra: '', paste: '', copied: false },
});
let S = load();
function load() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) {
      const s = JSON.parse(raw), d = defaultState();
      return { ...d, ...s, profile: { ...d.profile, ...(s.profile || {}) }, draft: { ...d.draft, ...(s.draft || {}) } };
    }
  } catch (e) { /* corrupted storage: start fresh */ }
  return defaultState();
}
let saveT = 0;
function save(now) {
  clearTimeout(saveT);
  const w = () => { try { localStorage.setItem(STORE_KEY, JSON.stringify(S)); } catch (e) { toast('Could not save: storage is full.'); } };
  if (now) w(); else saveT = setTimeout(w, 250);
}

const ui = { sel: null, sheet: null, parseError: '', progressMetric: 'e1rm', fresh: null };

/* ================= Helpers ================= */
const $ = (s, r = document) => r.querySelector(s);
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const round = (v, step = 0.25) => Math.round(v / step) * step;
const fmtKg = (v) => (v == null || v === '' || isNaN(v)) ? '' : (Math.round(v * 100) / 100).toString();
const kgL = (v) => (v > 0 ? fmtKg(v) : 'BW');
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const isoDay = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const fmtDate = (t) => { const d = new Date(t); return `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}`; };
function fmtClock(ms) {
  const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`;
}
function fmtDur(ms) { const m = Math.round(ms / 60000); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; }
function fmtRest(s) { return s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${s}s`; }
function fmtTonnes(kg) { return kg >= 1000 ? `${(kg / 1000).toFixed(1)} t` : `${Math.round(kg)} kg`; }
function numFrom(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return isFinite(v) ? v : null;
  const m = String(v).replace(',', '.').match(/-?\d+(\.\d+)?/);
  return m ? parseFloat(m[0]) : null;
}
function secsFrom(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return v <= 10 ? Math.round(v * 60) : Math.round(v);
  const s = String(v).toLowerCase();
  const mmss = s.match(/(\d+):(\d{2})/);
  if (mmss) return +mmss[1] * 60 + +mmss[2];
  const n = numFrom(s);
  if (n == null) return null;
  if (/min|m\b|'/.test(s)) return Math.round(n * 60);
  return n <= 10 ? Math.round(n * 60) : Math.round(n);
}
const e1rm = (kg, reps) => (kg > 0 && reps > 0) ? kg * (1 + Math.min(reps, 15) / 30) : 0;
const doneSets = (ex) => ex.sets.filter((s) => s.done && (s.reps > 0 || s.secs > 0));
const sessionVolume = (ses) => ses.exercises.reduce((a, ex) => a + doneSets(ex).reduce((b, s) => b + (s.kg || 0) * (s.reps || 0), 0), 0);
const isTimedSet = (s) => s.secs > 0 && !(s.reps > 0);
// "60 × 8", "BW × 12", "45s" or "10 kg, 45s" for a timed hold with extra weight.
const setLabel = (s, sep = ' × ') => isTimedSet(s) ? (s.kg > 0 ? `${fmtKg(s.kg)} kg, ${s.secs}s` : `${s.secs}s`) : `${kgL(s.kg)}${sep}${s.reps}`;
const TIMED_RE = /plank|\bhold\b|wall sit|dead hang|l-?sit|hollow|isometric|bridge hold|superman hold|static|\bhang\b/i;
const isTimedName = (n) => TIMED_RE.test(String(n || ''));
// Hold durations: plain numbers are seconds here (unlike rest times, where 2 means 2 minutes).
function holdSecs(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return v > 0 ? Math.round(v) : null;
  const s = String(v).toLowerCase();
  const mmss = s.match(/(\d+):(\d{2})/);
  if (mmss) return +mmss[1] * 60 + +mmss[2];
  const n = numFrom(s);
  if (n == null || n <= 0) return null;
  return /min/.test(s) ? Math.round(n * 60) : Math.round(n);
}
const looksLikeSeconds = (v) => /\d\s*(s|sec|secs|seconds)\b|\d:\d\d|\bmin/i.test(String(v ?? ''));
const sessionSetCount = (ses) => ses.exercises.reduce((a, ex) => a + doneSets(ex).length, 0);
const finished = () => S.sessions.filter((s) => s.endedAt).sort((a, b) => b.startedAt - a.startedAt);

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2200);
}
function buzz(p) {
  try { if (navigator.vibrate && (!navigator.userActivation || navigator.userActivation.hasBeenActive)) navigator.vibrate(p); } catch (e) { /* not supported */ }
}
/* ---- Sound that plays over Spotify/YouTube instead of pausing it ----
   iOS: Safari 17+ lets a page declare an "ambient" audio session, which mixes with other apps.
   Older iOS would pause your music for a beep, so Setlist stays silent there.
   Android Chrome: Web Audio does not take audio focus, so music keeps playing. */
const IS_IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const CAN_MIX = !IS_IOS || ('audioSession' in navigator);
try { if ('audioSession' in navigator) navigator.audioSession.type = 'ambient'; } catch (e) { /* not supported */ }
const soundOn = () => !!S.profile.sound && CAN_MIX;
let audioCtx = null, audioIdleT = 0;
function audio() {
  if (!soundOn()) return null;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state !== 'running') audioCtx.resume();
    clearTimeout(audioIdleT);
    // Let go of the audio hardware shortly after each sound.
    audioIdleT = setTimeout(() => { try { audioCtx.suspend(); } catch (e) { /* ignore */ } }, 1500);
    return audioCtx;
  } catch (e) { return null; }
}
function tones(list) {
  const ctx = audio(); if (!ctx) return;
  for (const [t, f, d] of list) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = f; o.type = 'sine';
    g.gain.setValueAtTime(0.0001, ctx.currentTime + t);
    g.gain.exponentialRampToValueAtTime(0.28, ctx.currentTime + t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + d);
    o.connect(g).connect(ctx.destination); o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + d + 0.02);
  }
}
const beep = () => tones([[0, 880, 0.15], [0.18, 880, 0.15], [0.36, 1320, 0.3]]);
const tick = () => tones([[0, 660, 0.08]]);
const goTone = () => tones([[0, 990, 0.18]]);
function unlockAudio() { audio(); }

/* ================= Exercise names + library ================= */
const STOP = new Set(['the', 'a', 'an', 'with', 'on', 'and', 'to', 'of', 'for', 'in', 'exercise']);
function normName(n) {
  return String(n || '').toLowerCase()
    .replace(/\bdbs?\b/g, 'dumbbell').replace(/\bbb\b/g, 'barbell').replace(/\bkb\b/g, 'kettlebell')
    .replace(/\bohp\b/g, 'overhead press').replace(/\brdl\b/g, 'romanian deadlift').replace(/\bez\b/g, 'ez')
    .replace(/dumbbells/g, 'dumbbell').replace(/pull-?ups?/g, 'pullup').replace(/chin-?ups?/g, 'chinup')
    .replace(/push-?ups?/g, 'pushup').replace(/sit-?ups?/g, 'situp').replace(/flies|flyes|flys/g, 'fly')
    .replace(/[^a-z0-9]+/g, ' ').trim();
}
function tokens(n) {
  return normName(n).split(' ').filter((t) => t && !STOP.has(t)).map((t) => {
    if (t.endsWith('sses')) return t.slice(0, -2);
    if (t.endsWith('ss') || t.length <= 3) return t;
    return t.endsWith('s') ? t.slice(0, -1) : t;
  });
}
const exKey = (n) => tokens(n).join(' ');

let DB = null, dbState = 'idle';
const matchCache = new Map();
async function loadDB() {
  if (DB || dbState === 'loading') return;
  dbState = 'loading';
  try {
    const r = await fetch(DB_URL);
    if (!r.ok) throw new Error(r.status);
    const j = await r.json();
    DB = j.map((x) => ({ ...x, _t: new Set(tokens(x.name)) }));
    const byName = new Map(DB.map((x) => [x.name, x]));
    ALIAS_MAP.clear();
    for (const [target, ...names] of ALIASES) {
      const hit = byName.get(target);
      if (hit) for (const n of [target, ...names]) ALIAS_MAP.set(exKey(n), hit);
    }
    dbState = 'ready';
    matchCache.clear();
    const a = document.activeElement;
    if (!a || !/INPUT|TEXTAREA/.test(a.tagName)) render();
  } catch (e) { dbState = 'error'; }
}
// Everyday gym names (what ChatGPT writes) mapped to the library's exact entry.
// First item is the library name, the rest are names people actually use.
const ALIASES = [
  ['Barbell Bench Press - Medium Grip', 'bench press', 'barbell bench press', 'flat bench press', 'flat barbell bench press'],
  ['Barbell Incline Bench Press - Medium Grip', 'incline bench press', 'incline barbell bench press', 'barbell incline bench press', 'incline barbell press'],
  ['Dumbbell Bench Press', 'dumbbell press', 'flat dumbbell press', 'flat dumbbell bench press', 'db bench press'],
  ['Incline Dumbbell Press', 'incline dumbbell bench press', 'incline db press'],
  ['Close-Grip Barbell Bench Press', 'close grip bench press'],
  ['Standing Military Press', 'overhead press', 'barbell overhead press', 'standing overhead press', 'military press', 'standing barbell press', 'ohp'],
  ['Dumbbell Shoulder Press', 'seated dumbbell shoulder press', 'dumbbell overhead press', 'seated dumbbell press', 'shoulder press'],
  ['Leverage Shoulder Press', 'machine shoulder press'],
  ['Arnold Dumbbell Press', 'arnold press'],
  ['Side Lateral Raise', 'lateral raise', 'dumbbell lateral raise', 'side raise', 'lateral raises'],
  ['Cable Seated Lateral Raise', 'cable lateral raise'],
  ['Reverse Flyes', 'rear delt fly', 'reverse fly', 'dumbbell rear delt fly', 'reverse dumbbell fly'],
  ['Reverse Machine Flyes', 'reverse pec deck', 'rear delt machine fly'],
  ['Face Pull', 'cable face pull', 'rope face pull'],
  ['Cable Crossover', 'cable fly', 'cable chest fly', 'cable flye', 'standing cable fly'],
  ['Butterfly', 'pec deck', 'pec deck fly', 'machine fly', 'chest fly machine', 'machine chest fly'],
  ['Dumbbell Flyes', 'dumbbell fly', 'flat dumbbell fly', 'chest fly'],
  ['Incline Dumbbell Flyes', 'incline dumbbell fly', 'incline fly'],
  ['Machine Bench Press', 'chest press', 'machine chest press', 'seated chest press'],
  ['Dips - Triceps Version', 'dips', 'dip', 'tricep dips', 'triceps dips', 'weighted dips', 'parallel bar dips'],
  ['Dips - Chest Version', 'chest dips'],
  ['Pushups', 'push ups', 'push-up', 'pushup'],
  ['Triceps Pushdown', 'tricep pushdown', 'cable tricep pushdown', 'cable pushdown', 'tricep pressdown', 'triceps pressdown'],
  ['Triceps Pushdown - Rope Attachment', 'rope pushdown', 'tricep rope pushdown', 'rope tricep pushdown', 'cable rope pushdown'],
  ['Cable Rope Overhead Triceps Extension', 'overhead tricep extension', 'overhead triceps extension', 'cable overhead tricep extension', 'overhead cable extension', 'rope overhead extension'],
  ['EZ-Bar Skullcrusher', 'skull crusher', 'skullcrusher', 'skull crushers', 'ez bar skull crusher', 'lying tricep extension'],
  ['Wide-Grip Lat Pulldown', 'lat pulldown', 'lat pull down', 'cable lat pulldown', 'wide grip lat pulldown', 'pulldown'],
  ['Close-Grip Front Lat Pulldown', 'close grip lat pulldown', 'close grip pulldown'],
  ['V-Bar Pulldown', 'v bar pulldown', 'neutral grip pulldown'],
  ['Straight-Arm Pulldown', 'straight arm pulldown', 'straight arm lat pulldown'],
  ['Pullups', 'pull ups', 'pull-up', 'pullup', 'weighted pull ups', 'pull up'],
  ['Chin-Up', 'chin ups', 'chinup', 'chin up'],
  ['Bent Over Barbell Row', 'barbell row', 'bent over row', 'bent-over row', 'barbell bent over row', 'pendlay row'],
  ['One-Arm Dumbbell Row', 'dumbbell row', 'one arm dumbbell row', 'single arm dumbbell row', 'single-arm dumbbell row', 'db row'],
  ['Seated Cable Rows', 'seated cable row', 'cable row', 'seated row', 'low row'],
  ['T-Bar Row with Handle', 't bar row', 't-bar row'],
  ['Leverage Iso Row', 'machine row', 'chest supported row'],
  ['Barbell Shrug', 'shrugs', 'barbell shrugs'],
  ['Dumbbell Shrug', 'dumbbell shrugs'],
  ['Dumbbell Bicep Curl', 'bicep curl', 'biceps curl', 'dumbbell curl', 'dumbbell biceps curl', 'standing dumbbell curl'],
  ['Barbell Curl', 'barbell bicep curl', 'barbell biceps curl', 'standing barbell curl'],
  ['EZ-Bar Curl', 'ez bar curl', 'ez curl'],
  ['Hammer Curls', 'hammer curl', 'dumbbell hammer curl'],
  ['Incline Dumbbell Curl', 'incline curl', 'incline dumbbell bicep curl'],
  ['Preacher Curl', 'preacher curls', 'ez bar preacher curl', 'barbell preacher curl'],
  ['Cable Hammer Curls - Rope Attachment', 'rope hammer curl', 'cable hammer curl'],
  ['Barbell Squat', 'squat', 'back squat', 'barbell back squat', 'squats', 'high bar squat'],
  ['Front Barbell Squat', 'front squat', 'barbell front squat'],
  ['Goblet Squat', 'dumbbell goblet squat', 'kettlebell goblet squat'],
  ['Hack Squat', 'machine hack squat', 'hack squats'],
  ['Split Squat with Dumbbells', 'bulgarian split squat', 'dumbbell bulgarian split squat', 'bulgarian split squats', 'split squat'],
  ['Barbell Deadlift', 'deadlift', 'conventional deadlift', 'deadlifts'],
  ['Romanian Deadlift', 'rdl', 'barbell romanian deadlift', 'romanian deadlifts'],
  ['Stiff-Legged Dumbbell Deadlift', 'dumbbell romanian deadlift', 'dumbbell rdl'],
  ['Sumo Deadlift', 'sumo deadlifts'],
  ['Trap Bar Deadlift', 'hex bar deadlift'],
  ['Leg Press', 'leg presses', 'machine leg press', '45 degree leg press'],
  ['Leg Extensions', 'leg extension', 'machine leg extension', 'quad extension'],
  ['Lying Leg Curls', 'leg curl', 'lying leg curl', 'hamstring curl', 'leg curls'],
  ['Seated Leg Curl', 'seated hamstring curl'],
  ['Standing Calf Raises', 'calf raise', 'standing calf raise', 'calf raises', 'machine calf raise'],
  ['Seated Calf Raise', 'seated calf raises'],
  ['Barbell Hip Thrust', 'hip thrust', 'hip thrusts', 'glute bridge machine'],
  ['Barbell Glute Bridge', 'glute bridge'],
  ['Dumbbell Lunges', 'lunges', 'lunge', 'walking lunges', 'dumbbell walking lunge', 'walking lunge', 'dumbbell lunge'],
  ['Barbell Lunge', 'barbell lunges'],
  ['Good Morning', 'good mornings', 'barbell good morning'],
  ['Crunches', 'crunch', 'sit ups', 'situp'],
  ['Cable Crunch', 'kneeling cable crunch', 'rope crunch'],
  ['Hanging Leg Raise', 'hanging leg raises', 'hanging knee raise', 'leg raises'],
  ['Plank', 'planks', 'front plank'],
  ['Ab Roller', 'ab wheel', 'ab wheel rollout', 'ab rollout'],
  ['One-Arm Kettlebell Swings', 'kettlebell swing', 'kettlebell swings', 'kb swing'],
  ['Standing Dumbbell Upright Row', 'upright row', 'dumbbell upright row'],
  ['Smith Machine Upright Row', 'barbell upright row'],
];
const ALIAS_MAP = new Map();
// Grip and stance words that barely change the movement: an extra one in a library name costs less.
const SOFT = new Set(['medium', 'grip', 'version', 'standing', 'seated', 'flat', 'attachment', 'machine', 'full', 'range', 'motion']);

function matchExercise(name) {
  if (!DB || !name) return null;
  const k = exKey(name);
  if (matchCache.has(k)) return matchCache.get(k);
  if (ALIAS_MAP.has(k)) { const hit = ALIAS_MAP.get(k); matchCache.set(k, hit); return hit; }
  const q = new Set(tokens(name));
  let best = null, bestScore = 0;
  for (const x of DB) {
    let inter = 0; for (const t of q) if (x._t.has(t)) inter++;
    if (!inter) continue;
    let extra = 0; for (const t of x._t) if (!q.has(t)) extra += SOFT.has(t) ? 0.3 : 1;
    const missing = q.size - inter;
    const score = (2 * inter) / (2 * inter + extra + missing);
    if (score > bestScore || (score === bestScore && best && x.name.length < best.name.length)) { bestScore = score; best = x; }
  }
  const res = bestScore >= 0.6 ? best : null;
  matchCache.set(k, res);
  return res;
}
function exInfo(ex) {
  if (ex.dbId && DB) { const f = DB.find((x) => x.id === ex.dbId); if (f) return f; }
  return matchExercise(ex.name);
}
const imgUrl = (x, i = 0) => (x && x.images && x.images[i]) ? DB_BASE + 'exercises/' + x.images[i] : null;
function searchDB(q) {
  if (!DB) return [];
  const qt = tokens(q);
  if (!qt.length) return [];
  return DB.map((x) => {
    const nm = normName(x.name);
    let s = 0;
    for (const t of qt) { if (x._t.has(t)) s += 2; else if (nm.includes(t)) s += 1; else return null; }
    return { x, s: s - x._t.size * 0.05 };
  }).filter(Boolean).sort((a, b) => b.s - a.s).slice(0, 30).map((r) => r.x);
}
function isBarbell(ex) {
  const info = exInfo(ex);
  if (info) return info.equipment === 'barbell';
  const n = normName(ex.name);
  if (/dumbbell|machine|cable|kettlebell|smith|band|goblet/.test(n)) return false;
  return /barbell|back squat|front squat|deadlift|bench press/.test(n);
}

/* ================= History lookups ================= */
function lastPerformance(name, beforeTs = Infinity) {
  const k = exKey(name);
  for (const ses of finished()) {
    if (ses.startedAt >= beforeTs) continue;
    const ex = ses.exercises.find((e) => exKey(e.name) === k && doneSets(e).length);
    if (ex) return { at: ses.startedAt, sets: doneSets(ex), target: ex.target };
  }
  return null;
}
function bestBefore(name, beforeTs) {
  const k = exKey(name); let best = 0, heavy = 0, hold = 0;
  for (const ses of S.sessions) {
    if (!ses.endedAt || ses.startedAt >= beforeTs) continue;
    for (const ex of ses.exercises) {
      if (exKey(ex.name) !== k) continue;
      for (const s of doneSets(ex)) { best = Math.max(best, e1rm(s.kg, s.reps)); heavy = Math.max(heavy, s.kg || 0); hold = Math.max(hold, s.secs || 0); }
    }
  }
  return { best, heavy, hold };
}
function sessionPRs(ses) {
  const out = [];
  for (const ex of ses.exercises) {
    const holds = doneSets(ex).filter(isTimedSet);
    if (holds.length) {
      const prevHold = bestBefore(ex.name, ses.startedAt).hold, longest = Math.max(...holds.map((s) => s.secs));
      if (prevHold && longest > prevHold) out.push({ name: ex.name, text: `Longest hold: ${longest}s (was ${prevHold}s)` });
      continue;
    }
    const ds = doneSets(ex).filter((s) => s.kg > 0);
    if (!ds.length) continue;
    const prev = bestBefore(ex.name, ses.startedAt);
    if (!prev.best) continue;
    const top = ds.reduce((a, s) => (e1rm(s.kg, s.reps) > e1rm(a.kg, a.reps) ? s : a));
    const heavy = Math.max(...ds.map((s) => s.kg));
    if (heavy > prev.heavy) out.push({ name: ex.name, text: `Heaviest ever: ${fmtKg(heavy)} kg (was ${fmtKg(prev.heavy)})` });
    else if (e1rm(top.kg, top.reps) > prev.best + 0.01) out.push({ name: ex.name, text: `${fmtKg(top.kg)} kg × ${top.reps}, best estimated max ${Math.round(e1rm(top.kg, top.reps))} kg` });
  }
  return out;
}

/* ================= ChatGPT relay: prompt out ================= */
function dayType() { return S.draft.type === 'Custom' ? (S.draft.custom.trim() || 'a workout of your choice') : S.draft.type; }
function relevantHistory(type) {
  const all = finished();
  const t = type.toLowerCase();
  let picked = all.filter((s) => (s.title + ' ' + (s.focus || '')).toLowerCase().includes(t.split(' ')[0]));
  if (!picked.length) picked = all;
  return picked.slice(0, 3);
}
function buildPrompt() {
  const type = dayType();
  const hist = relevantHistory(type);
  const lines = [];
  lines.push(`You are my strength coach. Build today's gym workout: ${type}.`);
  if (S.profile.about.trim()) lines.push('', 'About me: ' + S.profile.about.trim());
  if (S.draft.extra.trim()) lines.push('', 'Today: ' + S.draft.extra.trim());
  lines.push('');
  if (hist.length) {
    lines.push('My recent sessions (newest first, weight in kg × reps, holds in seconds):');
    for (const s of hist) {
      const parts = s.exercises.filter((e) => doneSets(e).length)
        .map((e) => `${e.name} ${doneSets(e).map((x) => setLabel(x, '×')).join(', ')}`);
      lines.push(`- ${isoDay(s.startedAt)} ${s.title}: ${parts.join(' | ')}`);
    }
    lines.push('', 'Apply progressive overload: where I hit the top of the rep range on all sets, add weight; otherwise aim for more reps at the same weight.');
  } else {
    lines.push('I have no logged history yet. Suggest sensible, conservative starting weights; I will adjust them.');
  }
  lines.push(
    'Pick 5 to 7 exercises with common English names (for example "Barbell Bench Press", "Dumbbell Lateral Raise").',
    '',
    'Reply with ONLY a JSON code block in exactly this shape, nothing before or after it:',
    '```json',
    '{"title":"Push Day","focus":"Chest, shoulders, triceps","notes":"One short coaching tip","exercises":[{"name":"Barbell Bench Press","sets":4,"reps":"6-8","weight":60,"rest":120,"notes":"optional cue"}]}',
    '```',
    'weight is in kg per set (use 0 for bodyweight), rest is in seconds.',
    'For timed exercises such as planks or holds, use "seconds": 30 instead of "reps".'
  );
  return lines.join('\n');
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch (e) {
    const ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', '');
    ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch (x) { ok = false; }
    ta.remove(); return ok;
  }
}

/* ================= ChatGPT relay: answer back in ================= */
function tryJSON(t) {
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) t = fence[1];
  const start = t.search(/[[{]/);
  if (start < 0) return null;
  const close = t[start] === '{' ? '}' : ']';
  const end = t.lastIndexOf(close);
  if (end <= start) return null;
  const s = t.slice(start, end + 1);
  const fixes = [s, s.replace(/,\s*([}\]])/g, '$1'), s.replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/,\s*([}\]])/g, '$1')];
  for (const c of fixes) { try { return JSON.parse(c); } catch (e) { /* try next */ } }
  return null;
}
function normalizeExercise(e) {
  if (typeof e === 'string') return parseLine(e) || { name: e, sets: 3 };
  const name = String(e.name || e.exercise || e.title || '').trim();
  if (!name) return null;
  const out = { name, reps: e.reps ?? e.repetitions ?? e.rep_range ?? '', weight: numFrom(e.weight ?? e.kg ?? e.load ?? e.weight_kg),
    rest: secsFrom(e.rest ?? e.rest_seconds ?? e.restSeconds ?? e.rest_sec), notes: e.notes || e.cue || e.tip || '' };
  if (Array.isArray(e.sets)) {
    out.setsList = e.sets.map((s) => (typeof s === 'object' ? { reps: numFrom(s.reps), kg: numFrom(s.weight ?? s.kg) } : { reps: numFrom(s), kg: out.weight }));
    out.sets = out.setsList.length;
  } else out.sets = clamp(parseInt(e.sets, 10) || 3, 1, 12);
  out.reps = String(out.reps ?? '').trim();
  const explicit = holdSecs(e.seconds ?? e.secs ?? e.duration ?? e.duration_seconds ?? e.time ?? e.hold);
  if (explicit || looksLikeSeconds(out.reps) || (isTimedName(name) && !out.setsList)) {
    out.mode = 'time';
    out.secs = explicit || ((looksLikeSeconds(out.reps) || numFrom(out.reps) >= 10) ? holdSecs(out.reps) : null);
    out.reps = '';
    if (out.setsList) out.setsList = e.sets.map((s) => ({ secs: holdSecs(typeof s === 'object' ? (s.seconds ?? s.secs ?? s.duration ?? s.reps) : s) || out.secs, kg: typeof s === 'object' ? numFrom(s.weight ?? s.kg) : out.weight }));
  }
  return out;
}
const LINE_RE = /^\s*(?:\d+[.)]\s*)?[-*•]?\s*(.+?)\s*[:\-–—,]?\s+(\d+)\s*(?:sets?\s*(?:of|x|×)?|x|×)\s*(\d+(?:\s*[-–]\s*\d+)?)(?:\s*reps?)?(?:[^\d]{0,8}?(\d+(?:[.,]\d+)?)\s*kg)?/i;
function parseLine(line) {
  const clean = line.replace(/\*\*/g, '');
  const m = clean.match(LINE_RE);
  if (!m) return null;
  const out = { name: m[1].replace(/[:\-–—,]+$/, '').trim(), sets: clamp(+m[2], 1, 12), reps: m[3].replace(/\s/g, ''), weight: m[4] ? numFrom(m[4]) : null, rest: null, notes: '' };
  const after = clean.slice(m.index + m[0].length);
  if (/^\s*(s|sec|secs|seconds)\b/i.test(after) || isTimedName(out.name)) { out.mode = 'time'; out.secs = parseInt(out.reps, 10) || null; out.reps = ''; }
  return out;
}
function parsePlan(text) {
  text = String(text || '').trim();
  if (!text) throw new Error('Paste ChatGPT\'s answer into the box first.');
  const obj = tryJSON(text);
  let plan = null;
  if (obj) {
    const src = Array.isArray(obj) ? { exercises: obj } : (obj.workout && obj.workout.exercises ? obj.workout : obj);
    const list = src.exercises || src.Exercises || src.plan;
    if (Array.isArray(list)) {
      plan = { title: src.title || src.name || '', focus: src.focus || '', notes: src.notes || src.tip || '', exercises: list.map(normalizeExercise).filter(Boolean) };
    }
  }
  if (!plan) {
    const ex = text.split(/\n/).map(parseLine).filter(Boolean);
    if (ex.length) plan = { title: '', focus: '', notes: '', exercises: ex };
  }
  if (!plan || !plan.exercises.length) {
    throw new Error('No exercises found in that text. Make sure you copied ChatGPT\'s full answer, including the JSON block.');
  }
  return plan;
}

/* ================= Building workouts ================= */
function makeExercise(pe) {
  const prev = lastPerformance(pe.name);
  const info = matchExercise(pe.name);
  const base = { id: uid(), name: pe.name, dbId: info ? info.id : null, rest: pe.rest || S.profile.defaultRest, notes: pe.notes || '' };
  const timed = pe.mode === 'time' || (pe.mode == null && isTimedName(pe.name));
  if (timed) {
    const secs = pe.secs || holdSecs(pe.reps) || (prev && prev.sets[0] && prev.sets[0].secs) || 30;
    const spec = pe.setsList || Array.from({ length: pe.sets || 3 }, () => ({ secs: pe.secs, kg: pe.weight }));
    const sets = spec.map((s, i) => {
      const p = prev ? (prev.sets[i] || prev.sets[prev.sets.length - 1]) : null;
      return { kg: s.kg ?? pe.weight ?? (p ? p.kg : null), secs: s.secs ?? pe.secs ?? (p && p.secs) ?? secs, reps: null, done: false };
    });
    return { ...base, mode: 'time', target: `${secs}s`, sets };
  }
  const target = pe.reps != null ? String(pe.reps) : '';
  const low = parseInt(target, 10) || null;
  const spec = pe.setsList || Array.from({ length: pe.sets || 3 }, () => ({ reps: low, kg: pe.weight }));
  const sets = spec.map((s, i) => {
    const p = prev ? (prev.sets[i] || prev.sets[prev.sets.length - 1]) : null;
    return { kg: s.kg ?? pe.weight ?? (p ? p.kg : null), reps: s.reps ?? low ?? (p ? p.reps : null), done: false };
  });
  return { ...base, mode: 'reps', target, sets };
}
// Switch an exercise between counting reps and timing holds.
function setMode(ex, mode) {
  if (ex.mode === mode) return;
  ex.mode = mode;
  ex.sets.forEach((s) => {
    if (s.done) return;
    if (mode === 'time') { s.secs = s.secs || 30; s.reps = null; } else { s.reps = s.reps || 10; s.secs = null; }
  });
  ex.target = mode === 'time' ? `${ex.sets[0].secs || 30}s` : '';
}
function startSession(plan) {
  S.active = {
    id: uid(), title: plan.title || (S.draft.type === 'Custom' ? (S.draft.custom || 'Workout') : `${S.draft.type} day`),
    focus: plan.focus || '', notes: plan.notes || '', startedAt: Date.now(), endedAt: null,
    exercises: plan.exercises.map(makeExercise),
  };
  ui.sel = firstOpenSet();
  S.draft.paste = ''; S.draft.copied = false; ui.parseError = '';
  save(true);
  location.hash = '#/workout';
}
function repeatSession(ses) {
  S.draft.type = DAY_TYPES.includes(ses.title.split(' ')[0]) ? ses.title.split(' ')[0] : S.draft.type;
  startSession({ title: ses.title, focus: ses.focus, notes: '', exercises: ses.exercises.map((e) => (e.mode === 'time'
    ? { name: e.name, sets: e.sets.length, mode: 'time', secs: Math.max(...e.sets.map((x) => x.secs || 0)) || null, rest: e.rest, notes: e.notes }
    : { name: e.name, sets: e.sets.length, reps: e.target, mode: 'reps', rest: e.rest, notes: e.notes })) });
}
function firstOpenSet(fromEx, fromIdx) {
  const a = S.active; if (!a) return null;
  const flat = [];
  a.exercises.forEach((ex) => ex.sets.forEach((s, i) => flat.push({ ex: ex.id, i, done: s.done })));
  const at = fromEx == null ? -1 : flat.findIndex((x) => x.ex === fromEx && x.i === fromIdx);
  const ordered = [...flat.slice(at + 1), ...flat.slice(0, at + 1)];
  const hit = ordered.find((x) => !x.done);
  return hit ? { ex: hit.ex, i: hit.i } : null;
}
const findEx = (id) => S.active && S.active.exercises.find((e) => e.id === id);

/* ================= Timers =================
   One timer at a time, stored with timestamps so it stays right after a reload or a trip to Spotify.
   kind 'rest': after a set.  kind 'work': a timed set (plank).  kind 'free': the quick timer. */
const LEAD = 3; // seconds of "get ready" before a hold starts
function startTimer(t) {
  S.timer = { alerted: false, lastTick: null, ...t };
  save(true); unlockAudio(); tickTimer();
}
function startRest(sec, startAt = Date.now()) {
  startTimer({ kind: 'rest', label: 'Rest', startsAt: startAt, endsAt: startAt + sec * 1000, total: sec });
}
function startHold(ex, i) {
  const s = ex.sets[i], secs = s.secs || 30, now = Date.now();
  ui.sel = { ex: ex.id, i };
  startTimer({ kind: 'work', label: `${ex.name}, set ${i + 1}`, ex: ex.id, i, startsAt: now + LEAD * 1000, endsAt: now + (LEAD + secs) * 1000, total: secs });
  render();
}
function startFree(secs) {
  const now = Date.now();
  S.profile.timerSecs = secs;
  startTimer({ kind: 'free', label: 'Timer', startsAt: now + LEAD * 1000, endsAt: now + (LEAD + secs) * 1000, total: secs });
}
function clearTimer() { S.timer = null; save(true); tickTimer(); }
// A hold finished (or was stopped early): log it and roll into rest.
function completeHold(heldSecs, at = Date.now()) {
  const t = S.timer, ex = findEx(t.ex), s = ex && ex.sets[t.i];
  S.timer = null;
  if (!s) { save(true); tickTimer(); return; }
  s.secs = Math.max(1, Math.round(heldSecs)); s.done = true;
  const allDone = S.active.exercises.every((e) => e.sets.every((x) => x.done));
  ui.sel = firstOpenSet(ex.id, t.i);
  if (!allDone) startRest(ex.rest, at); else { save(true); toast('Every set done. Tap Finish when you\'re ready.'); }
  if (route().name === 'workout' && !(document.activeElement && document.activeElement.tagName === 'INPUT')) render();
}
function timerButtons(t, phase) {
  if (phase === 'over') return `<button type="button" data-action="timer-close">Close</button>`;
  if (t.kind === 'rest') return `<button type="button" data-action="timer-add" data-d="-15" aria-label="15 seconds less">−15</button>
     <button type="button" data-action="timer-add" data-d="15" aria-label="15 seconds more">+15</button>
     <button type="button" class="go" data-action="timer-close">Skip</button>`;
  if (t.kind === 'work') return `<button type="button" data-action="timer-close" aria-label="Cancel this hold">✕</button>
     <button type="button" class="go" data-action="hold-stop">Done</button>`;
  return `<button type="button" data-action="timer-add" data-d="15" aria-label="15 seconds more">+15</button>
     <button type="button" class="go" data-action="timer-close">Stop</button>`;
}
function tickTimer() {
  const bar = $('#restbar');
  const t = S.timer;
  if (!t) { bar.hidden = true; bar.dataset.mode = ''; document.body.classList.remove('resting'); return; }
  const now = Date.now();
  if (t.kind === 'work' && now >= t.endsAt) {
    if (now - t.endsAt < 5000) { buzz([250, 120, 400]); beep(); }
    toast(`${t.total}s held. Set logged.`);
    completeHold(t.total, t.endsAt); return;
  }
  const phase = now < t.startsAt ? 'lead' : now < t.endsAt ? 'run' : 'over';
  if (phase === 'over' && now - t.endsAt > 4000) { clearTimer(); return; }
  document.body.classList.add('resting');

  // Sounds and buzzes: 3-2-1 before a hold, last 3 seconds of a hold, and the end.
  const secLeft = Math.ceil(((phase === 'lead' ? t.startsAt : t.endsAt) - now) / 1000);
  const mark = phase + secLeft;
  if (t.lastTick !== mark) {
    const first = t.lastTick == null; t.lastTick = mark;
    if (!first && phase === 'lead' && secLeft <= 3) { tick(); buzz(40); }
    if (!first && phase === 'run' && t.kind !== 'rest' && secLeft <= 3 && secLeft > 0) { tick(); buzz(40); }
    if (!first && phase === 'run' && now - t.startsAt < 400 && t.kind !== 'rest') { goTone(); buzz(120); }
  }
  if (phase === 'over' && !t.alerted) { t.alerted = true; save(); buzz([250, 120, 250, 120, 400]); beep(); }

  const big = phase === 'lead' ? String(secLeft) : phase === 'run' ? fmtClock(t.endsAt - now + 999) : 'Go';
  const sub = phase === 'lead' ? `Get ready: ${esc(t.label)}` : phase === 'over' ? (t.kind === 'rest' ? 'Rest is over. Next set.' : 'Time!') : (t.kind === 'work' ? `Hold: ${esc(t.label)}` : esc(t.label));
  const mode = t.kind + phase;
  if (bar.dataset.mode !== mode) {
    bar.innerHTML = `<div class="t"></div><div class="lbl"></div>${timerButtons(t, phase)}<i class="drain"></i>`;
    bar.dataset.mode = mode;
  }
  bar.querySelector('.t').textContent = big;
  bar.querySelector('.lbl').innerHTML = sub;
  bar.classList.toggle('over', phase === 'over');
  bar.classList.toggle('work', t.kind !== 'rest' && phase === 'run');
  bar.classList.toggle('lead', phase === 'lead');
  const d = bar.querySelector('.drain');
  if (d) d.style.width = phase === 'run' ? `${clamp((t.endsAt - now) / (t.total * 1000), 0, 1) * 100}%` : phase === 'lead' ? '100%' : '0%';
  bar.hidden = false;
}
setInterval(() => {
  tickTimer();
  const c = $('#wo-clock'); if (c && S.active) c.textContent = fmtClock(Date.now() - S.active.startedAt);
}, 200);

/* ================= Wake lock (screen stays on mid-workout) ================= */
let wakeLock = null;
async function keepAwake(on) {
  try {
    if (on && !wakeLock && 'wakeLock' in navigator && document.visibilityState === 'visible') {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch (e) { wakeLock = null; }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { keepAwake(route().name === 'workout' && !!S.active); tickTimer(); } });

/* ================= Icons + art ================= */
const ICON = {
  chev: '<svg class="chev" viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>',
  copy: '<svg viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h8"/></svg>',
  ext: '<svg viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
  paste: '<svg viewBox="0 0 24 24"><rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1M9 11h6M9 15h4"/></svg>',
  play: '<svg viewBox="0 0 24 24"><path d="M7 4l13 8-13 8z"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  dots: '<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  swap: '<svg viewBox="0 0 24 24"><path d="M7 4L3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>',
  info: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/></svg>',
  up: '<svg viewBox="0 0 24 24"><path d="M12 19V5M6 11l6-6 6 6"/></svg>',
  down: '<svg viewBox="0 0 24 24"><path d="M12 5v14M6 13l6 6 6-6"/></svg>',
  clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  minus: '<svg viewBox="0 0 24 24"><path d="M5 12h14"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6"/></svg>',
};
function plateGlyph(name) {
  const cols = ['#D8352A', '#2F6BD3', '#EDBF33', '#3D9C50'];
  let h = 0; for (const c of name) h = (h * 31 + c.charCodeAt(0)) | 0;
  const col = cols[Math.abs(h) % 4];
  return `<svg viewBox="0 0 30 30" aria-hidden="true"><circle cx="15" cy="15" r="13" fill="${col}"/><circle cx="15" cy="15" r="9" fill="none" stroke="rgba(0,0,0,.25)" stroke-width="1.5"/><circle cx="15" cy="15" r="3" fill="#1F2228"/></svg>`;
}
function barArt() {
  return `<svg class="bar-art" viewBox="0 0 120 80" aria-hidden="true"><rect x="0" y="37" width="120" height="6" rx="2" fill="#868A8F"/>
    <rect x="20" y="10" width="14" height="60" rx="3" fill="#D8352A"/><rect x="36" y="13" width="12" height="54" rx="3" fill="#EDBF33"/>
    <rect x="50" y="16" width="10" height="48" rx="3" fill="#3D9C50"/><rect x="62" y="31" width="8" height="18" rx="2" fill="#5A5F68"/></svg>`;
}
function plateLoad(total) {
  const bar = S.profile.bar;
  if (!total || total < bar) return null;
  let side = (total - bar) / 2; const out = [];
  for (const p of PLATES) { while (side >= p - 1e-9) { out.push(p); side = round(side - p, 0.001); } }
  return { plates: out, rest: side };
}
function plateSVG(total) {
  const load = plateLoad(total);
  if (!load) return `<div class="plates"><div class="per-side"><b>Under the bar</b>Lighter than an empty ${fmtKg(S.profile.bar)} kg bar.</div></div>`;
  let x = 26; const parts = [];
  parts.push('<rect x="0" y="29" width="26" height="6" rx="2" fill="#868A8F"/>', '<rect x="22" y="22" width="6" height="20" rx="1.5" fill="#9DA1A7"/>');
  x = 30;
  for (const p of load.plates) {
    const st = PLATE_STYLE[p], w = p >= 10 ? 11 : p >= 5 ? 8 : 6;
    parts.push(`<rect x="${x}" y="${32 - st.h / 2}" width="${w}" height="${st.h}" rx="2.5" fill="${st.c}"/>`);
    x += w + 1.5;
  }
  parts.push(`<rect x="${x}" y="27" width="5" height="10" rx="1.5" fill="#9DA1A7"/>`, `<rect x="${x + 5}" y="29.5" width="18" height="5" rx="2" fill="#868A8F"/>`);
  const w = x + 24;
  const label = load.plates.length ? load.plates.map(fmtKg).join(' + ') + ' kg' : 'Empty bar';
  const note = load.rest > 0.01 ? `${fmtKg(load.rest * 2)} kg can't be loaded with standard plates.` : `On a ${fmtKg(S.profile.bar)} kg bar.`;
  return `<div class="plates"><svg viewBox="0 0 ${w} 64" style="width:${w * 1.3}px;height:83px" role="img" aria-label="Plates per side: ${label}">${parts.join('')}</svg>
    <div class="per-side"><b>${label}</b>${load.plates.length ? 'Per side. ' : ''}${note}</div></div>`;
}


/* ================= One-time import of old ChatGPT workouts ================= */
const IMPORT_PROMPT = [
  "I'm moving my workout log into a gym app. Go through this whole conversation and list every workout I did, oldest first.",
  '',
  'Reply with only one JSON code block in exactly this format:',
  '{"setlist_import": 1, "workouts": [',
  '  {"date": "2026-11-03", "title": "Push day", "exercises": [',
  '    {"name": "Bench Press", "sets": [{"kg": 60, "reps": 8}, {"kg": 60, "reps": 8}, {"kg": 62.5, "reps": 6}]},',
  '    {"name": "Plank", "sets": [{"seconds": 45}, {"seconds": 45}]}',
  '  ]}',
  ']}',
  '',
  'Rules:',
  '- One object per set, so 3 sets means 3 objects.',
  '- If I told you what I actually lifted, use those numbers. Otherwise use what you planned for me.',
  '- kg is the weight per set. Use 0 for bodyweight. For timed exercises such as planks, use "seconds" instead of "reps".',
  '- Use the plain, common English exercise name.',
  "- Dates as YYYY-MM-DD. If you don't know the exact date, give your best estimate. Leave out workouts you can't place at all.",
  '- Leave out workouts I planned but told you I skipped.',
  '- If there are more than 15 workouts, send the oldest 15 first and wait until I say "next".',
].join('\n');

function parseDay(v) {
  if (!v) return null;
  const t = String(v);
  let m = t.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3], 18).getTime();
  m = t.match(/(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
  if (m) return new Date(+m[3], +m[2] - 1, +m[1], 18).getTime();
  const d = Date.parse(t);
  return isNaN(d) ? null : d;
}
function importExercise(e) {
  if (!e) return null;
  const name = String(e.name || e.exercise || '').trim();
  if (!name) return null;
  const raw = Array.isArray(e.sets) ? e.sets
    : Array.from({ length: clamp(parseInt(e.sets, 10) || 0, 0, 12) }, () => ({ kg: e.kg ?? e.weight, reps: e.reps, seconds: e.seconds ?? e.secs }));
  const sets = raw.map((x) => {
    if (typeof x === 'number') return { kg: null, reps: x, secs: null, done: true };
    if (!x || typeof x !== 'object') return null;
    const kg = numFrom(x.kg ?? x.weight);
    const reps = parseInt(x.reps, 10) || null;
    const secs = holdSecs(x.seconds ?? x.secs ?? x.duration ?? x.time) || null;
    return { kg: kg > 0 ? kg : null, reps: reps || null, secs: reps ? null : secs, done: true };
  }).filter((x) => x && (x.reps > 0 || x.secs > 0));
  if (!sets.length) return null;
  const timed = sets.every((x) => x.secs > 0);
  let target;
  if (timed) target = `${Math.max(...sets.map((x) => x.secs))}s`;
  else {
    const count = {};
    sets.forEach((x) => { count[x.reps] = (count[x.reps] || 0) + 1; });
    target = String(Object.keys(count).sort((a, b) => count[b] - count[a])[0]);
  }
  const info = matchExercise(name);
  return { id: uid(), name, dbId: info ? info.id : null, rest: S.profile.defaultRest, notes: '', mode: timed ? 'time' : 'reps', target, sets };
}
function parseHistory(text) {
  text = String(text || '').trim();
  if (!text) throw new Error('Paste ChatGPT\'s answer into the box first.');
  const obj = tryJSON(text);
  const list = obj && (Array.isArray(obj) ? obj : obj.workouts || obj.sessions || obj.history);
  if (!Array.isArray(list)) throw new Error('No workouts found in that text. Copy ChatGPT\'s whole answer, including the JSON block.');
  const out = [];
  let skipped = 0;
  for (const w of list) {
    const at = w && parseDay(w.date || w.day);
    const exercises = at && at < Date.now() + 864e5 ? (w.exercises || []).map(importExercise).filter(Boolean) : [];
    if (!exercises.length) { skipped++; continue; }
    const mins = clamp(parseInt(w.duration_min || w.minutes, 10) || 60, 10, 240);
    out.push({ id: uid(), title: String(w.title || w.name || 'Workout').trim(), focus: '', notes: String(w.notes || ''), startedAt: at, endedAt: at + mins * 6e4, exercises });
  }
  if (!out.length) throw new Error('ChatGPT\'s answer has no workouts with a date and logged sets. Ask it to fill in dates and sets.');
  // Leave out workouts Setlist already has: same day and the same title or an exercise in common.
  const canon = (n) => { const m = matchExercise(n); return m ? m.id : exKey(n); };
  const seen = new Map();
  const mark = (ses) => {
    const k = isoDay(ses.startedAt);
    if (!seen.has(k)) seen.set(k, new Set());
    seen.get(k).add('title:' + exKey(ses.title));
    ses.exercises.forEach((e) => seen.get(k).add(canon(e.name)));
  };
  S.sessions.forEach(mark);
  const fresh = [];
  let dupes = 0;
  for (const w of out.sort((a, b) => a.startedAt - b.startedAt)) {
    const have = seen.get(isoDay(w.startedAt));
    if (have && (have.has('title:' + exKey(w.title)) || w.exercises.some((e) => have.has(canon(e.name))))) { dupes++; continue; }
    fresh.push(w); mark(w);
  }
  return { fresh, dupes, skipped };
}
function viewImport() {
  const im = ui.imp || (ui.imp = { text: '', found: null, err: '' });
  const last = S.lastImport && S.sessions.some((x) => x.importId === S.lastImport.id) ? S.lastImport : null;
  let result = '';
  if (im.found) {
    const { fresh, dupes, skipped } = im.found;
    const extra = [dupes ? `${dupes} already in your history` : '', skipped ? `${skipped} without a date or sets` : ''].filter(Boolean).join(', ');
    if (!fresh.length) {
      result = `<div class="parse-error">Nothing new to add${extra ? `: ${extra}` : ''}.</div>`;
    } else {
      const n = fresh.length, plural = n === 1 ? '' : 's';
      const rows = [...fresh].reverse().slice(0, 8).map((w) => {
        const d = new Date(w.startedAt);
        return `<div class="list-item"><div class="date-tile"><span class="num">${d.getDate()}</span><span>${MONTHS[d.getMonth()].slice(0, 3)}</span></div>
          <div class="grow"><div class="title">${esc(w.title)}</div><div class="sub">${esc(w.exercises.map((e) => e.name).join(', '))}</div></div></div>`;
      }).join('');
      result = `<div class="import-result">
        <p><b>${n} workout${plural}</b> from ${fmtDate(fresh[0].startedAt)} to ${fmtDate(fresh[n - 1].startedAt)}.${extra ? ` Left out: ${extra}.` : ''}</p>
        <div class="list">${rows}</div>${n > 8 ? `<p class="faint small">And ${n - 8} more.</p>` : ''}
        <button type="button" class="btn chalk block" data-action="import-commit">Add ${n} workout${plural} to history</button></div>`;
    }
  }
  return `<a class="btn ghost sm" href="#/settings">${ICON.back}You</a>
  <header class="page-head"><h1>Import from ChatGPT</h1>
    <p>Bring your old workouts over once, so your history, records and progress charts start full.</p></header>
  <div class="steps">
    <section class="step ${im.copied ? 'done' : ''}">
      <h3>Ask ChatGPT for your history</h3>
      <p>Paste this prompt into the ChatGPT chat where you planned your workouts. Used more than one chat? Repeat this for each one. Workouts that are already in Setlist get left out.</p>
      <div class="actions">
        <button type="button" class="btn chalk" data-action="import-copy">${ICON.copy}${im.copied ? 'Copied' : 'Copy prompt'}</button>
        <a class="btn ghost" href="https://chatgpt.com/" target="_blank" rel="noopener">${ICON.ext}Open ChatGPT</a>
      </div>
      <details><summary class="small faint" style="margin-top:10px;cursor:pointer">See the prompt</summary><div class="prompt-preview">${esc(IMPORT_PROMPT)}</div></details>
    </section>
    <section class="step">
      <h3>Paste the answer here</h3>
      <p>If ChatGPT sends your history in parts, add each part on its own.</p>
      <textarea class="input" data-bind-imp="1" placeholder="Paste ChatGPT's answer" rows="4">${esc(im.text)}</textarea>
      ${im.err ? `<div class="parse-error">${esc(im.err)}</div>` : ''}
      <div class="actions">
        <button type="button" class="btn chalk" data-action="import-check">Check workouts</button>
        <button type="button" class="btn ghost" data-action="import-paste">${ICON.paste}Paste</button>
      </div>
      ${result}
    </section>
  </div>
  ${last ? `<section class="section"><h2>Last import</h2><p class="muted small">${last.count} workout${last.count === 1 ? '' : 's'} added on ${fmtDate(last.at)}.</p>
    <button type="button" class="btn ghost block" data-action="import-undo">Undo this import</button></section>` : ''}`;
}

/* ================= Router ================= */
function route() {
  const h = location.hash.replace(/^#\/?/, '');
  const [name, arg] = h.split('/');
  return { name: name || 'today', arg: arg ? decodeURIComponent(arg) : null };
}
window.addEventListener('hashchange', () => { ui.sheet = ui.sheetAfterNav || null; ui.sheetAfterNav = null; render(); window.scrollTo(0, 0); });

function render() {
  const r = route();
  const main = $('#main');
  let html = '';
  if (r.name === 'workout') html = S.active ? viewWorkout() : viewToday();
  else if (r.name === 'history') html = viewHistory();
  else if (r.name === 'session') html = viewSession(r.arg);
  else if (r.name === 'progress') html = r.arg ? viewExerciseProgress(r.arg) : viewProgress();
  else if (r.name === 'settings') html = viewSettings();
  else if (r.name === 'import') html = viewImport();
  else html = viewToday();
  main.innerHTML = html;
  const tab = { workout: 'today', session: 'history', import: 'settings' }[r.name] || r.name;
  document.querySelectorAll('#tabbar a').forEach((a) => {
    a.classList.toggle('on', a.dataset.tab === tab);
    if (a.dataset.tab === 'today') {
      a.href = S.active ? '#/workout' : '#/';
      let dot = a.querySelector('.live');
      if (S.active && !dot) { dot = document.createElement('i'); dot.className = 'live'; a.appendChild(dot); }
      if (!S.active && dot) dot.remove();
    }
  });
  renderSheet();
  keepAwake(r.name === 'workout' && !!S.active);
  tickTimer();
}

/* ================= Views ================= */
function greeting() {
  const d = new Date(), h = d.getHours();
  const part = h < 6 ? 'night' : h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening';
  return `${DAYS_LONG[d.getDay()]} ${part}`;
}
function weekStats() {
  const now = new Date(); const day = (now.getDay() + 6) % 7;
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - day).getTime();
  const wk = finished().filter((s) => s.startedAt >= monday);
  const vol = wk.reduce((a, s) => a + sessionVolume(s), 0);
  const sets = wk.reduce((a, s) => a + sessionSetCount(s), 0);
  return { count: wk.length, vol, sets };
}

function viewToday() {
  const a = S.active;
  if (a) {
    const total = a.exercises.reduce((x, e) => x + e.sets.length, 0), done = a.exercises.reduce((x, e) => x + e.sets.filter((s) => s.done).length, 0);
    return `<header class="page-head"><p class="hello">${esc(greeting())}</p><h1>Back at it?</h1></header>
      <a class="resume" href="#/workout">${barArt()}
        <h2>${esc(a.title)}</h2>
        <p>${done} of ${total} sets done, started ${fmtClock(Date.now() - a.startedAt)} ago</p>
        <p><b>Back to your workout</b></p></a>`;
  }
  const d = S.draft;
  const ws = weekStats();
  const prompt = buildPrompt();
  const past = finished().slice(0, 4);
  return `
  <header class="page-head">
    <p class="hello">${esc(greeting())}</p>
    <h1>What are we lifting?</h1>
  </header>
  <div class="chips" role="group" aria-label="Workout type">
    ${DAY_TYPES.map((t) => `<button type="button" class="chip" data-action="type" data-v="${esc(t)}" aria-pressed="${d.type === t}">${esc(t)}</button>`).join('')}
  </div>
  ${d.type === 'Custom' ? `<label class="field"><span>Describe the workout</span><input class="input" data-bind="custom" value="${esc(d.custom)}" placeholder="Back and biceps, 45 minutes"></label>` : ''}
  <label class="field"><span>Anything about today? (optional)</span><input class="input" data-bind="extra" value="${esc(d.extra)}" placeholder="Left shoulder feels tight, only 45 minutes"></label>

  <div class="steps">
    <section class="step ${d.copied ? 'done' : ''}">
      <h3>Get your plan from ChatGPT</h3>
      <p>The prompt includes your recent lifts, so ChatGPT can push you a little further than last time.</p>
      <div class="actions">
        <button type="button" class="btn chalk" data-action="copy-prompt">${ICON.copy}${d.copied ? 'Copied' : 'Copy prompt'}</button>
        <a class="btn ghost" href="https://chatgpt.com/" target="_blank" rel="noopener" data-action="open-gpt">${ICON.ext}Open ChatGPT</a>
      </div>
      <details><summary class="small faint" style="margin-top:10px;cursor:pointer">See the prompt</summary><div class="prompt-preview">${esc(prompt)}</div></details>
    </section>
    <section class="step">
      <h3>Paste the answer here</h3>
      <p>Copy ChatGPT's whole reply. Setlist finds the workout in it.</p>
      <textarea class="input" data-bind="paste" placeholder="Paste ChatGPT's answer" rows="4">${esc(d.paste)}</textarea>
      ${ui.parseError ? `<div class="parse-error">${esc(ui.parseError)}</div>` : ''}
      <div class="actions">
        <button type="button" class="btn chalk" data-action="start-plan">${ICON.play}Start workout</button>
        <button type="button" class="btn ghost" data-action="paste-clip">${ICON.paste}Paste</button>
      </div>
    </section>
  </div>

  <div class="stats" aria-label="This week">
    <div><span class="num">${ws.count}</span><span>workouts this week</span></div>
    <div><span class="num">${ws.sets}</span><span>sets this week</span></div>
    <div><span class="num">${ws.vol >= 1000 ? (ws.vol / 1000).toFixed(1) + '<small>t</small>' : Math.round(ws.vol) + '<small>kg</small>'}</span><span>lifted this week</span></div>
  </div>

  <section class="section">
    <h2>Or skip ChatGPT</h2>
    <div class="list">
      ${past.map((s) => `<button type="button" class="list-item" data-action="repeat" data-id="${s.id}">
          <div class="grow"><div class="title">Repeat ${esc(s.title)}</div><div class="sub">${fmtDate(s.startedAt)}, ${s.exercises.length} exercises, weights from last time</div></div>${ICON.chev}</button>`).join('')}
      <button type="button" class="list-item" data-action="start-empty"><div class="grow"><div class="title">Start an empty workout</div><div class="sub">Add exercises from the library as you go</div></div>${ICON.chev}</button>
      <button type="button" class="list-item" data-action="timer-sheet"><div class="grow"><div class="title">Quick timer</div><div class="sub">Time a plank or any hold, no workout needed</div></div>${ICON.chev}</button>
    </div>
  </section>`;
}

function exMeta(ex) {
  const what = ex.mode === 'time' ? `${ex.sets.length} holds` : ex.target ? `${ex.sets.length} sets of ${esc(ex.target)}` : `${ex.sets.length} sets`;
  return `${what}, <button type="button" class="rest-link" data-action="rest-edit" data-ex="${ex.id}" aria-label="Change rest time, now ${fmtRest(ex.rest)}">rest ${fmtRest(ex.rest)}</button>`;
}
// Quick buttons under the selected set: start a rest right now, no set needed.
function quickRest(ex) {
  const opts = [...new Set([ex.rest, 60, 90, 120, 180])].sort((a, b) => a - b).slice(0, 4);
  return `<div class="quick-rest"><span>Rest now</span>${opts.map((v) => `<button type="button" class="chip sm ${v === ex.rest ? 'mine' : ''}" data-action="rest-now" data-v="${v}">${fmtRest(v)}</button>`).join('')}</div>`;
}
function viewWorkout() {
  const a = S.active;
  const total = a.exercises.reduce((x, e) => x + e.sets.length, 0);
  const done = a.exercises.reduce((x, e) => x + e.sets.filter((s) => s.done).length, 0);
  return `
  <div class="wo-head">
    <div class="spread">
      <span class="num clock" id="wo-clock">${fmtClock(Date.now() - a.startedAt)}</span>
      <div class="row" style="gap:8px">
        <button type="button" class="btn ghost sm" data-action="timer-sheet">${ICON.clock}Timer</button>
        <button type="button" class="btn chalk sm" data-action="finish">Finish</button>
      </div>
    </div>
    <div class="wo-progress" aria-label="${done} of ${total} sets done"><i style="width:${total ? (done / total) * 100 : 0}%"></i></div>
  </div>
  <h1 class="wo-title">${esc(a.title)}</h1>
  ${a.focus ? `<p class="wo-focus">${esc(a.focus)}</p>` : ''}
  ${a.notes ? `<div class="coach"><b>Coach:</b> ${esc(a.notes)}</div>` : ''}
  ${a.exercises.length ? a.exercises.map(viewExercise).join('') : `<div class="empty" style="margin-top:24px"><h3>No exercises yet</h3><p>Add your first exercise to start logging sets.</p></div>`}
  <button type="button" class="btn ghost block add-ex" data-action="add-ex">${ICON.plus}Add exercise</button>
  <div class="finish-zone">
    <button type="button" class="btn chalk block" data-action="finish">Finish workout</button>
    <button type="button" class="btn danger block" data-action="discard">Discard workout</button>
  </div>`;
}
function viewExercise(ex) {
  const info = exInfo(ex);
  const prev = lastPerformance(ex.name);
  const img = imgUrl(info);
  const complete = ex.sets.length && ex.sets.every((s) => s.done);
  const bar = isBarbell(ex);
  return `<section class="ex ${complete ? 'complete' : ''}" data-ex="${ex.id}">
    <div class="ex-head">
      <button type="button" class="thumb ${img ? '' : 'blank'}" data-action="howto" data-ex="${ex.id}" aria-label="How to do ${esc(ex.name)}">
        ${img ? `<img src="${img}" alt="" loading="lazy" onerror="this.parentNode.classList.add('blank');this.remove()">` : plateGlyph(ex.name)}
      </button>
      <div class="ex-name"><h3>${esc(ex.name)}</h3><div class="ex-meta">${exMeta(ex)}</div></div>
      <button type="button" class="icon-btn" data-action="ex-menu" data-ex="${ex.id}" aria-label="Options for ${esc(ex.name)}">${ICON.dots}</button>
    </div>
    ${ex.notes ? `<p class="ex-note">${esc(ex.notes)}</p>` : ''}
    <div class="sets">
      <div class="set-h"><span></span><span>Last time</span><span>kg</span><span>${ex.mode === 'time' ? 'Sec' : 'Reps'}</span><span></span></div>
      ${ex.sets.map((s, i) => viewSet(ex, s, i, prev, bar)).join('')}
    </div>
    <div class="ex-foot">
      <button type="button" class="btn ghost sm" data-action="add-set" data-ex="${ex.id}">${ICON.plus}Add set</button>
      ${ex.sets.length > 1 ? `<button type="button" class="btn ghost sm" data-action="del-set" data-ex="${ex.id}">${ICON.minus}Remove set</button>` : ''}
    </div>
  </section>`;
}

function viewSet(ex, s, i, prev, bar) {
  const p = prev ? prev.sets[i] : null;
  const sel = ui.sel && ui.sel.ex === ex.id && ui.sel.i === i;
  const timed = ex.mode === 'time';
  const t = S.timer;
  const running = timed && t && t.kind === 'work' && t.ex === ex.id && t.i === i;
  const second = timed
    ? `<input type="number" inputmode="numeric" step="5" min="0" aria-label="Set ${i + 1} seconds" data-field="secs" data-ex="${ex.id}" data-i="${i}" value="${s.secs ?? ''}" placeholder="${p && p.secs ? p.secs : '30'}">`
    : `<input type="number" inputmode="numeric" step="1" min="0" aria-label="Set ${i + 1} reps" data-field="reps" data-ex="${ex.id}" data-i="${i}" value="${s.reps ?? ''}" placeholder="${p ? p.reps ?? '' : ''}">`;
  const action = timed && !s.done
    ? `<button type="button" class="check play ${running ? 'running' : ''}" data-action="hold" data-ex="${ex.id}" data-i="${i}" aria-label="${running ? 'Hold running' : 'Start'} ${s.secs || 30} second timer for set ${i + 1}">${running ? ICON.clock : ICON.play}</button>`
    : `<button type="button" class="check" data-action="done" data-ex="${ex.id}" data-i="${i}" aria-label="${s.done ? 'Undo' : 'Complete'} set ${i + 1}" aria-pressed="${s.done}">${ICON.check}</button>`;
  const loader = !sel ? '' : `<div class="loader">
      <div class="steppers">
        <div class="stepper"><button type="button" data-action="step" data-field="kg" data-d="-1" aria-label="Less weight">−</button><span>${fmtKg(S.profile.increment)} kg</span><button type="button" data-action="step" data-field="kg" data-d="1" aria-label="More weight">+</button></div>
        ${timed
          ? `<div class="stepper"><button type="button" data-action="step" data-field="secs" data-d="-1" aria-label="5 seconds less">−</button><span>5 sec</span><button type="button" data-action="step" data-field="secs" data-d="1" aria-label="5 seconds more">+</button></div>`
          : `<div class="stepper"><button type="button" data-action="step" data-field="reps" data-d="-1" aria-label="One rep less">−</button><span>1 rep</span><button type="button" data-action="step" data-field="reps" data-d="1" aria-label="One rep more">+</button></div>`}
      </div>
      ${!timed && bar && s.kg ? plateSVG(s.kg) : ''}
      ${quickRest(ex)}
      ${timed && !s.done ? `<button type="button" class="btn ghost sm block" style="margin-top:8px" data-action="done" data-ex="${ex.id}" data-i="${i}">Log ${s.secs || 30}s without the timer</button>` : ''}
    </div>`;
  return `<div class="set ${s.done ? 'done' : ''} ${sel ? 'sel' : ''} ${running ? 'running' : ''}" data-action="sel" data-ex="${ex.id}" data-i="${i}">
      <span class="n">${i + 1}</span>
      <span class="prev">${p ? setLabel(p) : '<span class="faint">New</span>'}</span>
      <input type="number" inputmode="decimal" step="any" min="0" aria-label="Set ${i + 1} kg" data-field="kg" data-ex="${ex.id}" data-i="${i}" value="${fmtKg(s.kg)}" placeholder="${p && p.kg ? fmtKg(p.kg) : timed ? '' : '0'}">
      ${second}
      ${action}
    </div>${loader}`;
}

function viewHistory() {
  const all = finished();
  if (!all.length) return `<header class="page-head"><h1>History</h1></header>
    <div class="empty"><h3>Nothing logged yet</h3><p>Finished workouts show up here with every set you did.</p><a class="btn chalk" href="#/">Start a workout</a><a class="btn ghost" href="#/import">Import old workouts from ChatGPT</a></div>`;
  let out = `<header class="page-head"><h1>History</h1><p>${all.length} workout${all.length === 1 ? '' : 's'}, ${fmtTonnes(all.reduce((a, s) => a + sessionVolume(s), 0))} lifted in total.</p></header>`;
  let month = '';
  for (const s of all) {
    const d = new Date(s.startedAt), m = `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
    if (m !== month) { if (month) out += '</div>'; out += `<div class="month">${m}</div><div class="list">`; month = m; }
    out += `<a class="list-item" href="#/session/${s.id}">
      <div class="date-tile"><span class="num">${d.getDate()}</span><span>${DAYS[d.getDay()]}</span></div>
      <div class="grow"><div class="title">${esc(s.title)}</div><div class="sub">${s.exercises.length} exercises, ${sessionSetCount(s)} sets, ${fmtTonnes(sessionVolume(s))}, ${fmtDur(s.endedAt - s.startedAt)}</div></div>${ICON.chev}</a>`;
  }
  return out + '</div>';
}

function viewSession(id) {
  const s = S.sessions.find((x) => x.id === id);
  if (!s) return `<div class="empty"><h3>Workout not found</h3><p>It may have been deleted.</p><a class="btn" href="#/history">Back to history</a></div>`;
  const prs = sessionPRs(s);
  const fresh = ui.fresh === s.id;
  return `
  <a class="btn ghost sm" href="#/history">${ICON.back}History</a>
  <div class="summary-hero">
    <h1>${fresh ? 'Done.' : esc(s.title)}</h1>
    <p class="muted" style="margin-top:10px">${fresh ? esc(s.title) + ', ' : ''}${fmtDate(s.startedAt)}</p>
  </div>
  <div class="stats">
    <div><span class="num">${fmtDur(s.endedAt - s.startedAt).replace(' min', '<small>min</small>')}</span><span>duration</span></div>
    <div><span class="num">${sessionSetCount(s)}</span><span>sets</span></div>
    <div><span class="num">${(() => { const v = sessionVolume(s); return v >= 1000 ? (v / 1000).toFixed(1) + '<small>t</small>' : Math.round(v) + '<small>kg</small>'; })()}</span><span>lifted</span></div>
  </div>
  ${prs.length ? `<section class="section"><h2>New records</h2><div class="pr-list">${prs.map((p) => `<div class="pr"><i class="disc"></i><div><b>${esc(p.name)}</b><span>${esc(p.text)}</span></div></div>`).join('')}</div></section>` : ''}
  <section class="section"><h2>Every set</h2>
    ${s.exercises.map((ex) => {
      const ds = doneSets(ex); if (!ds.length) return '';
      const score = (x) => isTimedSet(x) ? x.secs : e1rm(x.kg, x.reps);
      const best = ds.reduce((a, x) => (score(x) > score(a) ? x : a), ds[0]);
      return `<div class="log-ex"><h3>${esc(ex.name)}</h3><div class="log-sets">${ds.map((x) => `<span class="${x === best && (x.kg || isTimedSet(x)) ? 'best' : ''}">${setLabel(x)}</span>`).join('')}</div></div>`;
    }).join('')}
  </section>
  <div class="finish-zone">
    <button type="button" class="btn chalk block" data-action="repeat" data-id="${s.id}">Do this workout again</button>
    <button type="button" class="btn danger block" data-action="del-session" data-id="${s.id}">Delete workout</button>
  </div>`;
}

function exerciseSeries() {
  const map = new Map();
  for (const s of [...finished()].reverse()) {
    for (const ex of s.exercises) {
      const ds = doneSets(ex); if (!ds.length) continue;
      const k = exKey(ex.name);
      if (!map.has(k)) map.set(k, { key: k, name: ex.name, points: [] });
      const e = map.get(k); e.name = ex.name;
      e.points.push({ at: s.startedAt, sid: s.id,
        e1rm: Math.max(...ds.map((x) => e1rm(x.kg, x.reps))),
        heavy: Math.max(...ds.map((x) => x.kg || 0)),
        volume: ds.reduce((a, x) => a + (x.kg || 0) * (x.reps || 0), 0),
        reps: Math.max(...ds.map((x) => x.reps || 0)),
        secs: Math.max(...ds.map((x) => x.secs || 0)), sets: ds });
    }
  }
  return [...map.values()].sort((a, b) => b.points[b.points.length - 1].at - a.points[a.points.length - 1].at);
}
function sparkPath(vals, w, h, pad = 2) {
  if (vals.length < 2) return '';
  const min = Math.min(...vals), max = Math.max(...vals), span = max - min || 1;
  return vals.map((v, i) => `${i ? 'L' : 'M'}${(pad + (i / (vals.length - 1)) * (w - pad * 2)).toFixed(1)},${(h - pad - ((v - min) / span) * (h - pad * 2)).toFixed(1)}`).join(' ');
}
function viewProgress() {
  const series = exerciseSeries();
  if (!series.length) return `<header class="page-head"><h1>Progress</h1></header>
    <div class="empty"><h3>No lifts to chart yet</h3><p>Finish a workout and every exercise gets its own progress chart here.</p><a class="btn chalk" href="#/">Start a workout</a></div>`;
  return `<header class="page-head"><h1>Progress</h1><p>Estimated one-rep max per exercise, from your best set each session.</p></header>
  <div class="list">${series.map((e) => {
    const last = e.points[e.points.length - 1];
    const held = e.points.every((p) => p.secs && !p.reps);
    const vals = e.points.map((p) => held ? p.secs : (p.e1rm || p.reps));
    const bestTxt = held ? Math.max(...e.points.map((p) => p.secs)) + 's hold' : last.heavy ? fmtKg(Math.max(...e.points.map((p) => p.heavy))) + ' kg' : Math.max(...e.points.map((p) => p.reps)) + ' reps';
    return `<a class="list-item" href="#/progress/${encodeURIComponent(e.key)}">
      <div class="grow"><div class="title">${esc(e.name)}</div><div class="sub">${e.points.length} session${e.points.length === 1 ? '' : 's'}, best ${bestTxt}</div></div>
      ${vals.length > 1 ? `<svg class="spark" viewBox="0 0 72 28" aria-hidden="true"><path d="${sparkPath(vals, 72, 28)}"/></svg>` : ''}${ICON.chev}</a>`;
  }).join('')}</div>`;
}
function viewExerciseProgress(key) {
  const e = exerciseSeries().find((x) => x.key === key);
  if (!e) return `<div class="empty"><h3>No data for this exercise</h3><a class="btn" href="#/progress">Back to progress</a></div>`;
  const m = ui.progressMetric;
  const held = e.points.every((p) => p.secs && !p.reps);
  const bodyweight = held || e.points.every((p) => !p.heavy);
  const metric = held ? 'secs' : bodyweight ? 'reps' : m;
  const vals = e.points.map((p) => p[metric]);
  const unit = metric === 'reps' ? 'reps' : metric === 'secs' ? 'sec' : 'kg';
  const best = Math.max(...vals);
  const W = 320, H = 170, padL = 34, padB = 22, padT = 10, padR = 8;
  const min = Math.min(...vals), max = Math.max(...vals), lo = Math.floor(min * 0.95), hi = Math.ceil(max * 1.03) || 1, span = hi - lo || 1;
  const X = (i) => padL + (vals.length === 1 ? (W - padL - padR) / 2 : (i / (vals.length - 1)) * (W - padL - padR));
  const Y = (v) => padT + (1 - (v - lo) / span) * (H - padT - padB);
  const path = vals.map((v, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(' ');
  const area = vals.length > 1 ? `${path} L${X(vals.length - 1).toFixed(1)},${H - padB} L${X(0).toFixed(1)},${H - padB} Z` : '';
  const grid = [lo, lo + span / 2, hi].map((g) => `<line x1="${padL}" x2="${W - padR}" y1="${Y(g)}" y2="${Y(g)}" stroke="rgba(238,235,227,.08)"/><text x="${padL - 6}" y="${Y(g) + 4}" text-anchor="end" font-size="10" fill="#868A8F">${Math.round(g)}</text>`).join('');
  const label = { e1rm: 'Estimated max', heavy: 'Heaviest set', volume: 'Volume', reps: 'Most reps', secs: 'Longest hold' }[metric];
  return `<a class="btn ghost sm" href="#/progress">${ICON.back}Progress</a>
  <header class="page-head" style="margin-top:18px"><h1 style="font-size:44px">${esc(e.name)}</h1></header>
  <div class="big-best"><span class="num">${fmtKg(Math.round(best * 10) / 10)}<small> ${unit}</small></span><div class="muted small">${label}, best of ${e.points.length} session${e.points.length === 1 ? '' : 's'}</div></div>
  ${bodyweight ? '' : `<div class="seg" role="group" aria-label="Chart metric">
    ${[['e1rm', 'Est. max'], ['heavy', 'Heaviest'], ['volume', 'Volume']].map(([k, l]) => `<button type="button" data-action="metric" data-v="${k}" aria-pressed="${m === k}">${l}</button>`).join('')}</div>`}
  <div class="chart-wrap"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${label} over time">
    ${grid}
    ${area ? `<path d="${area}" fill="rgba(47,107,211,.16)"/>` : ''}
    <path d="${path}" fill="none" stroke="#2F6BD3" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>
    ${vals.map((v, i) => `<circle cx="${X(i)}" cy="${Y(v)}" r="${v === best ? 5 : 3.5}" fill="${v === best ? '#D8352A' : '#2F6BD3'}" stroke="#2A2E36" stroke-width="2"/>`).join('')}
    <text x="${padL}" y="${H - 5}" font-size="10" fill="#868A8F">${fmtDate(e.points[0].at)}</text>
    ${vals.length > 1 ? `<text x="${W - padR}" y="${H - 5}" font-size="10" fill="#868A8F" text-anchor="end">${fmtDate(e.points[e.points.length - 1].at)}</text>` : ''}
  </svg></div>
  <section class="section"><h2>Sessions</h2>
    ${[...e.points].reverse().map((p) => `<a class="log-ex" href="#/session/${p.sid}" style="display:block;text-decoration:none"><div class="spread"><b>${fmtDate(p.at)}</b><span class="muted small">${metric === 'reps' || metric === 'secs' ? '' : `est. max ${Math.round(p.e1rm)} kg`}</span></div>
      <div class="log-sets" style="margin-top:6px">${p.sets.map((x) => `<span>${setLabel(x)}</span>`).join('')}</div></a>`).join('')}
  </section>`;
}

function viewSettings() {
  const p = S.profile;
  const lib = dbState === 'ready' ? `${DB.length} exercises loaded, with pictures and how-to steps.` : dbState === 'error' ? 'Could not load the library. Check your connection.' : 'Loading the exercise library…';
  return `<header class="page-head"><h1>You</h1><p>This goes into every prompt, so ChatGPT plans for you, not for a stranger.</p></header>
  <label class="field"><span>About you</span>
    <textarea class="input" data-bind-profile="about" rows="5" placeholder="Example: 28, male, 80 kg, training 4x a week for 2 years. Goal: build muscle, especially chest and shoulders. Commercial gym with all equipment. Bad left knee, no jumping.">${esc(p.about)}</textarea></label>
  <label class="field"><span>Default rest between sets</span>
    <select class="input" data-bind-profile="defaultRest" data-num="1">${[45, 60, 75, 90, 120, 150, 180, 240].map((s) => `<option value="${s}" ${p.defaultRest === s ? 'selected' : ''}>${fmtRest(s)}</option>`).join('')}</select></label>
  <div class="row" style="gap:12px">
    <label class="field" style="flex:1"><span>Barbell weight (kg)</span>
      <select class="input" data-bind-profile="bar" data-num="1">${[20, 15, 10, 7.5].map((s) => `<option value="${s}" ${p.bar === s ? 'selected' : ''}>${s} kg</option>`).join('')}</select></label>
    <label class="field" style="flex:1"><span>Weight step</span>
      <select class="input" data-bind-profile="increment" data-num="1">${[1, 1.25, 2, 2.5, 5].map((s) => `<option value="${s}" ${p.increment === s ? 'selected' : ''}>${s} kg</option>`).join('')}</select></label>
  </div>

  <label class="field"><span>When a timer ends</span>
    <select class="input" data-bind-profile="sound" data-bool="1">
      <option value="1" ${p.sound ? 'selected' : ''}>Beep and vibrate</option>
      <option value="0" ${!p.sound ? 'selected' : ''}>Vibrate only, no sound</option>
    </select></label>
  <p class="faint small" style="margin-top:8px">${CAN_MIX
    ? 'Beeps play on top of Spotify or YouTube without pausing your music.' + (IS_IOS ? ' On iPhone the ringer switch must be on to hear them.' : '')
    : 'This iPhone can\'t play a beep without pausing your music, so Setlist stays silent and flashes the screen instead. Updating iOS fixes this.'}${IS_IOS ? ' iPhones don\'t vibrate for web apps.' : ''}</p>

  <section class="section"><h2>Your data</h2>
    <p class="muted small">Everything is stored on this phone only. Back it up now and then, or move it to a new phone.</p>
    <div class="stack">
      <a class="btn block chalk" href="#/import">Import old workouts from ChatGPT</a>
      <button type="button" class="btn block" data-action="export">Download backup</button>
      <label class="btn block ghost" style="cursor:pointer">Restore from backup<input type="file" accept="application/json,.json" data-action="import" class="sr"></label>
    </div>
  </section>
  <section class="section"><h2>Exercise library</h2>
    <p class="muted small">${lib} Source: the open free-exercise-db project.</p>
    ${dbState === 'error' ? '<button type="button" class="btn" data-action="retry-db">Try again</button>' : ''}
  </section>
  <section class="section"><h2>Start over</h2>
    <p class="muted small">Deletes every workout and setting on this device. Download a backup first if you want to keep anything.</p>
    <button type="button" class="btn danger" data-action="reset">Delete all data</button>
  </section>
  <p class="faint small" style="margin-top:40px">Setlist v1. Add it to your home screen for full-screen use and offline logging.</p>`;
}

/* ================= Sheets ================= */
let howtoTimer = 0;
function openSheet(s) { ui.sheet = s; renderSheet(); }
function closeSheet() { ui.sheet = null; renderSheet(); }
function renderSheet() {
  const el = $('#sheet');
  clearInterval(howtoTimer);
  const s = ui.sheet;
  if (!s) { el.hidden = true; el.innerHTML = ''; return; }
  let body = '';
  if (s.type === 'menu') {
    const ex = findEx(s.ex); if (!ex) { ui.sheet = null; return renderSheet(); }
    const idx = S.active.exercises.indexOf(ex);
    body = `<h2>${esc(ex.name)}</h2><div class="menu">
      <button type="button" data-action="howto" data-ex="${ex.id}">${ICON.info}How to do it</button>
      <button type="button" data-action="swap" data-ex="${ex.id}">${ICON.swap}Swap for another exercise</button>
      <button type="button" data-action="rest-edit" data-ex="${ex.id}">${ICON.clock}Rest time: ${fmtRest(ex.rest)}</button>
      ${ex.mode === 'time'
        ? `<button type="button" data-action="mode" data-v="reps" data-ex="${ex.id}">${ICON.swap}Count reps instead of time</button>`
        : `<button type="button" data-action="mode" data-v="time" data-ex="${ex.id}">${ICON.clock}Use a timer per set (planks, holds)</button>`}
      ${idx > 0 ? `<button type="button" data-action="move" data-d="-1" data-ex="${ex.id}">${ICON.up}Move up</button>` : ''}
      ${idx < S.active.exercises.length - 1 ? `<button type="button" data-action="move" data-d="1" data-ex="${ex.id}">${ICON.down}Move down</button>` : ''}
      <button type="button" class="red" data-action="del-ex" data-ex="${ex.id}">${ICON.trash}Remove exercise</button></div>`;
  } else if (s.type === 'timer') {
    const v = ui.timerSecs || 30;
    body = `<h2>Timer</h2><p class="muted">For planks, holds, or anything you want to time. A 3 second countdown comes first.</p>
      <div class="timer-pick">
        <button type="button" class="round" data-action="timer-set" data-d="-5" aria-label="5 seconds less">−</button>
        <output class="num" aria-live="polite">${fmtRest(v)}</output>
        <button type="button" class="round" data-action="timer-set" data-d="5" aria-label="5 seconds more">+</button>
      </div>
      <div class="chips" style="justify-content:center">${[20, 30, 45, 60, 90, 120, 180].map((x) => `<button type="button" class="chip" data-action="timer-set" data-v="${x}" aria-pressed="${v === x}">${fmtRest(x)}</button>`).join('')}</div>
      <button type="button" class="btn chalk block" style="margin-top:18px" data-action="timer-start">${ICON.play}Start ${fmtRest(v)} timer</button>`;
  } else if (s.type === 'rest') {
    const ex = findEx(s.ex);
    body = `<h2>Rest time</h2><p class="muted">For ${esc(ex.name)}</p><div class="chips">${[45, 60, 75, 90, 120, 150, 180, 240, 300].map((v) => `<button type="button" class="chip" data-action="rest-set" data-ex="${ex.id}" data-v="${v}" aria-pressed="${ex.rest === v}">${fmtRest(v)}</button>`).join('')}</div>`;
  } else if (s.type === 'search') {
    const q = s.q || '';
    body = `<h2>${s.mode === 'swap' ? 'Swap exercise' : 'Add exercise'}</h2>
      <input class="input" id="ex-search" data-action="search" value="${esc(q)}" placeholder="Search, for example incline press" autocomplete="off" enterkeyhint="search">
      <div class="search-results" id="search-results">${searchResults(q)}</div>`;
  } else if (s.type === 'howto') {
    const ex = findEx(s.ex);
    const info = ex ? exInfo(ex) : null;
    if (!info) {
      body = `<h2>${esc(ex ? ex.name : 'Exercise')}</h2><p class="muted">${dbState === 'ready' ? 'This exercise isn\'t in the library under this name. Swap it for a library match to get pictures and steps.' : 'The exercise library is still loading or offline.'}</p>
        ${ex && dbState === 'ready' ? `<button type="button" class="btn" data-action="swap" data-ex="${ex.id}">${ICON.swap}Find a match</button>` : ''}`;
    } else {
      const i0 = imgUrl(info, 0), i1 = imgUrl(info, 1);
      body = `<div class="howto"><h2>${esc(info.name)}</h2>
        ${i0 ? `<div class="howto-frames" aria-label="Start and end position"><img src="${i0}" alt="Start position"> ${i1 ? `<img src="${i1}" alt="End position" class="off">` : ''}</div>` : ''}
        <div class="tags">${[...(info.primaryMuscles || []), info.equipment, info.level].filter(Boolean).map((t) => `<span class="tag">${esc(t)}</span>`).join('')}</div>
        ${info.instructions && info.instructions.length ? `<ol>${info.instructions.map((t) => `<li>${esc(t)}</li>`).join('')}</ol>` : ''}
        ${ex.name !== info.name ? `<p class="faint small">Matched from "${esc(ex.name)}".</p>` : ''}</div>`;
      if (i1 && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        howtoTimer = setInterval(() => { const imgs = el.querySelectorAll('.howto-frames img'); if (imgs.length === 2) { imgs[1].classList.toggle('off'); } }, 1000);
      }
    }
  } else if (s.type === 'confirm') {
    body = `<h2>${esc(s.title)}</h2><p class="muted">${esc(s.text)}</p><div class="stack" style="margin-top:16px">
      <button type="button" class="btn ${s.danger ? 'danger' : 'chalk'} block" data-action="confirm-yes">${esc(s.yes)}</button>
      <button type="button" class="btn ghost block" data-action="close-sheet">${esc(s.no || 'Cancel')}</button></div>`;
  }
  el.innerHTML = `<div class="scrim" data-action="close-sheet"></div><div class="panel" role="dialog" aria-modal="true"><div class="grab"></div>${body}</div>`;
  el.hidden = false;
  const si = $('#ex-search'); if (si) setTimeout(() => si.focus(), 50);
}
function searchResults(q) {
  if (dbState !== 'ready') return `<p class="muted">${dbState === 'error' ? 'The exercise library could not load. You can still add a custom exercise.' : 'Loading the exercise library…'}</p>${q ? customResult(q) : ''}`;
  if (!q.trim()) return '<p class="faint small">Type a name, a muscle or a piece of equipment.</p>';
  const res = searchDB(q);
  return customResult(q) + res.map((x) => `<button type="button" class="result" data-action="pick" data-id="${esc(x.id)}">
    <span class="thumb">${imgUrl(x) ? `<img src="${imgUrl(x)}" alt="" loading="lazy">` : ''}</span>
    <span><b>${esc(x.name)}</b><small>${esc([x.equipment, (x.primaryMuscles || [])[0]].filter(Boolean).join(', '))}</small></span></button>`).join('');
}
const customResult = (q) => `<button type="button" class="result" data-action="pick-custom" data-v="${esc(q.trim())}"><span class="thumb blank">${plateGlyph(q)}</span><span><b>Use "${esc(q.trim())}"</b><small>Add as typed</small></span></button>`;
let confirmFn = null;
function confirmSheet(opts, fn) { confirmFn = fn; openSheet({ type: 'confirm', ...opts }); }

/* ================= Actions ================= */
// Changing a set also updates the later, unticked sets that still had the same value,
// so bumping set 1 from 60 to 62.5 kg moves the rest of the exercise along with it.
function setField(exId, i, field, value) {
  const ex = findEx(exId); if (!ex || !ex.sets[i]) return [];
  const old = ex.sets[i][field];
  ex.sets[i][field] = value;
  const changed = [];
  for (let j = i + 1; j < ex.sets.length; j++) {
    const s = ex.sets[j];
    if (s.done || s[field] !== old) break;
    s[field] = value; changed.push(j);
  }
  save();
  return changed;
}
const actions = {
  type(el) { S.draft.type = el.dataset.v; S.draft.copied = false; save(); render(); },
  async 'copy-prompt'() {
    const ok = await copyText(buildPrompt());
    if (ok) { S.draft.copied = true; save(); render(); toast('Prompt copied. Paste it into ChatGPT.'); } else toast('Copy failed. Open "See the prompt" and copy it by hand.');
  },
  'open-gpt'() { if (!S.draft.copied) { copyText(buildPrompt()).then((ok) => { if (ok) { S.draft.copied = true; save(); toast('Prompt copied for you.'); } }); } return true; },
  async 'paste-clip'() {
    try {
      const t = await navigator.clipboard.readText();
      if (!t) { toast('Your clipboard is empty.'); return; }
      S.draft.paste = t; ui.parseError = ''; save(); render();
    } catch (e) { toast('Long-press the box and choose Paste.'); $('[data-bind="paste"]')?.focus(); }
  },
  'start-plan'() {
    try { startSession(parsePlan(S.draft.paste)); }
    catch (e) { ui.parseError = e.message; render(); $('.parse-error')?.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
  },
  'start-empty'() { ui.sheetAfterNav = { type: 'search', mode: 'add', q: '' }; startSession({ title: 'Workout', exercises: [] }); },
  repeat(el) {
    const s = S.sessions.find((x) => x.id === el.dataset.id); if (!s) return;
    if (S.active) { toast('Finish or discard your current workout first.'); return; }
    repeatSession(s);
  },
  sel(el, ev) {
    if (ev.target.closest('input,button')) return;
    const exId = el.dataset.ex, i = +el.dataset.i;
    ui.sel = (ui.sel && ui.sel.ex === exId && ui.sel.i === i) ? null : { ex: exId, i };
    render();
  },
  done(el) {
    const ex = findEx(el.dataset.ex), i = +el.dataset.i, s = ex.sets[i];
    if (!s.done) {
      const prev = lastPerformance(ex.name);
      const p = prev ? prev.sets[i] || prev.sets[prev.sets.length - 1] : null;
      const timed = ex.mode === 'time', f = timed ? 'secs' : 'reps';
      if (s[f] == null || s[f] === '') s[f] = timed ? (p && p.secs) || holdSecs(ex.target) || 30 : p ? p.reps : parseInt(ex.target, 10) || null;
      if ((s.kg == null || s.kg === '') && p) s.kg = p.kg;
      if (!s[f]) { toast(timed ? 'Enter how many seconds you held it.' : 'Enter how many reps you did.'); ui.sel = { ex: ex.id, i }; render(); $(`input[data-field="${f}"][data-ex="${ex.id}"][data-i="${i}"]`)?.focus(); return; }
      if (S.timer && S.timer.kind === 'work' && S.timer.ex === ex.id && S.timer.i === i) S.timer = null;
      s.done = true; buzz(30);
      const allDone = S.active.exercises.every((e) => e.sets.every((x) => x.done));
      if (!allDone) startRest(ex.rest);
      ui.sel = firstOpenSet(ex.id, i);
      const nx = ex.sets[i + 1];
      if (nx && !nx.done && nx.kg == null && s.kg != null) nx.kg = s.kg;
      save(true); render();
      const row = $(`.set[data-ex="${ex.id}"][data-i="${i}"]`); if (row) row.classList.add('pop');
      if (allDone) toast('Every set done. Tap Finish when you\'re ready.');
      else if (ui.sel && ui.sel.ex !== ex.id) $(`.ex[data-ex="${ui.sel.ex}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    } else { s.done = false; ui.sel = { ex: ex.id, i }; save(true); render(); }
  },
  step(el) {
    if (!ui.sel) return;
    const ex = findEx(ui.sel.ex), s = ex && ex.sets[ui.sel.i]; if (!s) return;
    const d = +el.dataset.d, f = el.dataset.field;
    const next = f === 'kg' ? Math.max(0, round((s.kg || 0) + d * S.profile.increment, 0.25)) : f === 'secs' ? Math.max(5, (s.secs || 0) + d * 5) : Math.max(0, (s.reps || 0) + d);
    setField(ex.id, ui.sel.i, f, next);
    render();
  },
  'add-set'(el) {
    const ex = findEx(el.dataset.ex); const last = ex.sets[ex.sets.length - 1];
    ex.sets.push({ kg: last ? last.kg : null, reps: last ? last.reps : null, done: false });
    ui.sel = { ex: ex.id, i: ex.sets.length - 1 }; save(true); render();
  },
  'del-set'(el) {
    const ex = findEx(el.dataset.ex); if (ex.sets.length <= 1) return;
    ex.sets.pop(); if (ui.sel && ui.sel.ex === ex.id && ui.sel.i >= ex.sets.length) ui.sel = null; save(true); render();
  },
  'ex-menu'(el) { openSheet({ type: 'menu', ex: el.dataset.ex }); },
  howto(el) { openSheet({ type: 'howto', ex: el.dataset.ex }); },
  swap(el) { openSheet({ type: 'search', mode: 'swap', ex: el.dataset.ex, q: findEx(el.dataset.ex)?.name.replace(/\(.*\)/, '').trim() || '' }); },
  'add-ex'() { openSheet({ type: 'search', mode: 'add', q: '' }); },
  'rest-edit'(el) { openSheet({ type: 'rest', ex: el.dataset.ex }); },
  'rest-set'(el) { const ex = findEx(el.dataset.ex); ex.rest = +el.dataset.v; save(); closeSheet(); render(); },
  move(el) {
    const list = S.active.exercises, ex = findEx(el.dataset.ex), i = list.indexOf(ex), j = i + +el.dataset.d;
    if (j < 0 || j >= list.length) return;
    list.splice(i, 1); list.splice(j, 0, ex); save(true); closeSheet(); render();
  },
  'del-ex'(el) {
    const ex = findEx(el.dataset.ex);
    confirmSheet({ title: `Remove ${ex.name}?`, text: ex.sets.some((s) => s.done) ? 'The sets you already logged for it are removed too.' : 'You can add it back from the library.', yes: 'Remove exercise', danger: true }, () => {
      S.active.exercises = S.active.exercises.filter((e) => e.id !== ex.id); if (ui.sel && ui.sel.ex === ex.id) ui.sel = null; save(true); render();
    });
  },
  pick(el) { pickExercise(DB.find((x) => x.id === el.dataset.id)); },
  'pick-custom'(el) { if (el.dataset.v) pickExercise(null, el.dataset.v); },
  'close-sheet'() { closeSheet(); },
  'confirm-yes'() { const fn = confirmFn; confirmFn = null; closeSheet(); fn && fn(); },
  'timer-add'(el) {
    const t = S.timer; if (!t) return;
    const d = +el.dataset.d * 1000;
    t.endsAt = Math.max(Date.now() + 1000, t.endsAt + d); t.total = Math.max(1, t.total + d / 1000); save(); tickTimer();
  },
  'timer-close'() {
    const t = S.timer; S.timer = null; save(true); tickTimer();
    if (t && t.kind === 'work') render();
  },
  'hold-stop'() {
    const t = S.timer; if (!t || t.kind !== 'work') return;
    const held = Math.max(0, (Date.now() - t.startsAt) / 1000);
    if (held < 1) { S.timer = null; save(true); tickTimer(); render(); return; }
    completeHold(held);
  },
  hold(el) {
    const ex = findEx(el.dataset.ex), i = +el.dataset.i;
    const t = S.timer;
    if (t && t.kind === 'work' && t.ex === ex.id && t.i === i) return;
    startHold(ex, i);
  },
  'rest-now'(el) { startRest(+el.dataset.v); },
  'timer-sheet'() { ui.timerSecs = S.profile.timerSecs || 30; openSheet({ type: 'timer' }); },
  'timer-set'(el) { ui.timerSecs = clamp(el.dataset.v ? +el.dataset.v : (ui.timerSecs || 30) + +el.dataset.d, 5, 3600); renderSheet(); },
  'timer-start'() { const secs = ui.timerSecs || 30; closeSheet(); startFree(secs); },
  mode(el) {
    const ex = findEx(el.dataset.ex); setMode(ex, el.dataset.v); save(true); closeSheet(); render();
    toast(el.dataset.v === 'time' ? `${ex.name} now uses a timer per set.` : `${ex.name} now counts reps.`);
  },
  finish() {
    const a = S.active;
    const done = a.exercises.reduce((x, e) => x + doneSets(e).length, 0);
    const open = a.exercises.reduce((x, e) => x + e.sets.filter((s) => !s.done).length, 0);
    if (!done) { confirmSheet({ title: 'No sets logged yet', text: 'Complete at least one set to save this workout, or discard it.', yes: 'Discard workout', no: 'Keep training', danger: true }, discard); return; }
    if (open) confirmSheet({ title: 'Finish workout?', text: `${open} set${open === 1 ? ' is' : 's are'} not ticked off. Only completed sets are saved.`, yes: 'Finish workout', no: 'Keep training' }, finishWorkout);
    else finishWorkout();
  },
  discard() { confirmSheet({ title: 'Discard this workout?', text: 'Nothing from this session is saved.', yes: 'Discard workout', danger: true }, discard); },
  'del-session'(el) {
    confirmSheet({ title: 'Delete this workout?', text: 'It disappears from your history and progress charts. This cannot be undone.', yes: 'Delete workout', danger: true }, () => {
      S.sessions = S.sessions.filter((s) => s.id !== el.dataset.id); save(true); location.hash = '#/history';
    });
  },
  metric(el) { ui.progressMetric = el.dataset.v; render(); },
  export() {
    const blob = new Blob([JSON.stringify({ app: 'setlist', version: 1, exportedAt: new Date().toISOString(), data: S }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `setlist-backup-${isoDay(Date.now())}.json`;
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    toast('Backup downloaded.');
  },
  async 'import-copy'() {
    const ok = await copyText(IMPORT_PROMPT);
    if (ok) { ui.imp.copied = true; render(); toast('Prompt copied. Paste it into your ChatGPT chat.'); } else toast('Copy failed. Open "See the prompt" and copy it by hand.');
  },
  async 'import-paste'() {
    try {
      const t = await navigator.clipboard.readText();
      if (!t) { toast('Your clipboard is empty.'); return; }
      ui.imp.text = t; actions['import-check']();
    } catch (e) { toast('Long-press the box and choose Paste.'); $('[data-bind-imp]')?.focus(); }
  },
  'import-check'() {
    const im = ui.imp;
    try { im.found = parseHistory(im.text); im.err = ''; } catch (e) { im.found = null; im.err = e.message; }
    render();
    setTimeout(() => $('.import-result, .parse-error')?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 60);
  },
  'import-commit'() {
    const fresh = ui.imp.found && ui.imp.found.fresh;
    if (!fresh || !fresh.length) return;
    const id = uid();
    fresh.forEach((w) => { w.importId = id; S.sessions.push(w); });
    S.sessions.sort((a, b) => b.startedAt - a.startedAt);
    S.lastImport = { id, count: fresh.length, at: Date.now() };
    ui.imp = { text: '', found: null, err: '', copied: ui.imp.copied };
    save(true); render(); window.scrollTo(0, 0);
    toast(`${fresh.length} workout${fresh.length === 1 ? '' : 's'} added to your history.`);
  },
  'import-undo'() {
    const last = S.lastImport; if (!last) return;
    confirmSheet({ title: 'Undo this import?', text: `The ${last.count} imported workout${last.count === 1 ? '' : 's'} are removed. Workouts you logged in Setlist stay.`, yes: 'Remove imported workouts', danger: true }, () => {
      S.sessions = S.sessions.filter((x) => x.importId !== last.id); S.lastImport = null;
      save(true); render(); toast('Import undone.');
    });
  },
  'retry-db'() { dbState = 'idle'; loadDB(); render(); },
  reset() {
    confirmSheet({ title: 'Delete all data?', text: 'Every workout, record and setting on this device is removed. This cannot be undone.', yes: 'Delete all data', danger: true }, () => {
      S = defaultState(); save(true); location.hash = '#/'; render(); toast('All data deleted.');
    });
  },
};
function discard() { S.active = null; ui.sel = null; if (S.timer && S.timer.kind !== 'free') S.timer = null; save(true); location.hash = '#/'; render(); }
function finishWorkout() {
  const a = S.active;
  a.endedAt = Date.now();
  if (S.timer && S.timer.kind !== 'free') S.timer = null;
  a.exercises = a.exercises.map((e) => ({ ...e, sets: e.sets.filter((s) => s.done && (s.reps > 0 || s.secs > 0)) })).filter((e) => e.sets.length);
  S.sessions.unshift(a); S.active = null; ui.sel = null; ui.fresh = a.id;
  save(true); buzz([60, 60, 120]);
  location.hash = '#/session/' + a.id;
}
function pickExercise(info, customName) {
  const s = ui.sheet; if (!S.active) return;
  const name = info ? info.name : customName;
  if (s.mode === 'swap') {
    const ex = findEx(s.ex);
    ex.name = name; ex.dbId = info ? info.id : null;
    const prev = lastPerformance(name);
    if (prev) ex.sets.forEach((x, i) => { if (!x.done) { const p = prev.sets[i] || prev.sets[prev.sets.length - 1]; x.kg = p.kg; x.reps = x.reps ?? p.reps; } });
    toast(`Swapped to ${name}.`);
  } else {
    const ex = makeExercise({ name, sets: 3, reps: '8-12', rest: S.profile.defaultRest });
    if (info) ex.dbId = info.id;
    S.active.exercises.push(ex);
    ui.sel = { ex: ex.id, i: 0 };
    toast(`Added ${name}.`);
  }
  save(true); closeSheet(); render();
  if (s.mode !== 'swap') setTimeout(() => $(`.ex[data-ex="${S.active.exercises[S.active.exercises.length - 1].id}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 60);
}

/* ================= Events ================= */
document.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-action]');
  if (!el || el.tagName === 'INPUT') return;
  const fn = actions[el.dataset.action];
  if (!fn) return;
  const keep = fn(el, ev);
  if (keep !== true && (el.tagName === 'A')) ev.preventDefault();
});
document.addEventListener('input', (ev) => {
  const t = ev.target;
  if (t.dataset.bind) {
    S.draft[t.dataset.bind] = t.value;
    if (t.dataset.bind !== 'paste') S.draft.copied = false;
    if (t.dataset.bind === 'paste' && ui.parseError) { ui.parseError = ''; $('.parse-error')?.remove(); }
    save();
    const pv = $('.prompt-preview'); if (pv) pv.textContent = buildPrompt();
    const st = $('.step.done'); if (st && t.dataset.bind !== 'paste') { st.classList.remove('done'); const b = $('[data-action="copy-prompt"]'); if (b) b.innerHTML = ICON.copy + 'Copy prompt'; }
  } else if (t.dataset.bindImp) {
    ui.imp.text = t.value;
    if (ui.imp.found || ui.imp.err) { ui.imp.found = null; ui.imp.err = ''; $('.import-result')?.remove(); $('.step .parse-error')?.remove(); }
  } else if (t.dataset.bindProfile) {
    S.profile[t.dataset.bindProfile] = t.dataset.bool ? t.value === '1' : t.dataset.num ? +t.value : t.value; save();
  } else if (t.dataset.field && t.tagName === 'INPUT') {
    const raw = t.value === '' ? null : (t.dataset.field === 'kg' ? parseFloat(t.value.replace(',', '.')) : parseInt(t.value, 10));
    const v = (raw == null || isNaN(raw)) ? null : raw;
    const followers = setField(t.dataset.ex, +t.dataset.i, t.dataset.field, v);
    for (const j of followers) {
      const inp = $(`input[data-field="${t.dataset.field}"][data-ex="${t.dataset.ex}"][data-i="${j}"]`);
      if (inp) inp.value = t.dataset.field === 'kg' ? fmtKg(v) : (v ?? '');
    }
    if (t.dataset.field === 'kg') {
      const ex = findEx(t.dataset.ex); const ld = t.closest('.set')?.nextElementSibling;
      if (ex && ld && ld.classList.contains('loader') && isBarbell(ex)) {
        ld.querySelector('.plates')?.remove();
        if (v) ld.insertAdjacentHTML('beforeend', plateSVG(v));
      }
    }
  } else if (t.dataset.action === 'search') {
    ui.sheet.q = t.value; $('#search-results').innerHTML = searchResults(t.value);
  }
});
document.addEventListener('change', (ev) => {
  const t = ev.target;
  if (t.dataset.action === 'import' && t.files && t.files[0]) {
    const r = new FileReader();
    r.onload = () => {
      try {
        const j = JSON.parse(r.result); const data = j.data || j;
        if (!Array.isArray(data.sessions)) throw new Error('bad');
        confirmSheet({ title: 'Restore this backup?', text: `It has ${data.sessions.length} workouts and replaces everything on this device.`, yes: 'Restore backup' }, () => {
          const d = defaultState(); S = { ...d, ...data, profile: { ...d.profile, ...(data.profile || {}) }, draft: { ...d.draft, ...(data.draft || {}) } };
          save(true); render(); toast('Backup restored.');
        });
      } catch (e) { toast('That file is not a Setlist backup.'); }
    };
    r.readAsText(t.files[0]); t.value = '';
  }
});
document.addEventListener('focusin', (ev) => {
  const t = ev.target;
  if (t.tagName !== 'INPUT' || !t.dataset.field) return;
  const exId = t.dataset.ex, i = +t.dataset.i;
  if (!(ui.sel && ui.sel.ex === exId && ui.sel.i === i)) {
    ui.sel = { ex: exId, i };
    const field = t.dataset.field;
    render();
    const again = $(`input[data-field="${field}"][data-ex="${exId}"][data-i="${i}"]`);
    if (again) { again.focus({ preventScroll: true }); again.select(); }
  } else t.select();
});
document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape' && ui.sheet) closeSheet();
  if (ev.key === 'Enter' && ev.target.tagName === 'INPUT' && ev.target.dataset.field) ev.target.blur();
});

/* ================= Boot ================= */
if (S.active) { delete S.active.rest; ui.sel = firstOpenSet(); }
render();
loadDB();
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
