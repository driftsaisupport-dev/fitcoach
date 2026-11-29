/* FitCoach AI — main app. 100% client-side. Data lives in this browser's localStorage. */
'use strict';

// ================= utils =================
const $ = (s, r = document) => r.querySelector(s);
const app = $('#app'), layer = $('#layer');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 10);
const DAY = 86400000;
const dkey = (d = new Date()) => { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
const wday = (d = new Date()) => (new Date(d).getDay() + 6) % 7; // Mon = 0
const WD = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const fmtTime = s => { s = Math.max(0, Math.round(s)); const m = Math.floor(s / 60); return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
const fmtDate = k => new Date(k + 'T00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function toast(msg, ms = 2200) { const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.appendChild(t); setTimeout(() => t.remove(), ms); }
function ask(msg, ok = 'Yes', cancel = 'Cancel') {
  return new Promise(res => {
    const m = document.createElement('div'); m.className = 'modal';
    m.innerHTML = `<div class="sheet stack"><h3>${esc(msg)}</h3><div class="row"><button class="btn ghost grow" data-x="0">${cancel}</button><button class="btn grow" data-x="1">${ok}</button></div></div>`;
    m.onclick = e => { const b = e.target.closest('[data-x]'); if (b || e.target === m) { m.remove(); res(b?.dataset.x === '1'); } };
    document.body.appendChild(m);
  });
}
function sheet(html) {
  closeSheet(); const m = document.createElement('div'); m.className = 'modal'; m.id = 'sheet';
  m.innerHTML = `<div class="sheet stack">${html}</div>`; m.onclick = e => { if (e.target === m) closeSheet(); };
  document.body.appendChild(m); return m;
}
function closeSheet() { $('#sheet')?.remove(); }
function fileToDataURL(file, max = 520, q = 0.72) {
  return new Promise((res, rej) => {
    const timer = setTimeout(() => rej(new Error('timeout')), 20000);
    const _res = res; res = v => { clearTimeout(timer); _res(v); };
    const r = new FileReader();
    r.onload = () => { const img = new Image(); img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height)); const c = document.createElement('canvas');
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      if (!c.width || !c.height) return rej(new Error('empty image'));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); res(c.toDataURL('image/jpeg', q)); };
      img.onerror = rej; img.src = r.result; };
    r.onerror = rej; r.readAsDataURL(file);
  });
}
// speech + beep
let lastSpeak = 0, lastSpoken = '';
function speak(text, force) {
  if (!D?.settings?.voice || !('speechSynthesis' in window)) return;
  const now = Date.now();
  if (!force && text === lastSpoken && now - lastSpeak < 6000) return;
  if (!force && now - lastSpeak < 1200) return;
  lastSpeak = now; lastSpoken = text;
  try { const u = new SpeechSynthesisUtterance(text); u.rate = 1.08; speechSynthesis.cancel(); speechSynthesis.speak(u); } catch (e) { }
}
function speakCount(n) { if (!D?.settings?.voice || !('speechSynthesis' in window)) return; try { const u = new SpeechSynthesisUtterance(String(n)); u.rate = 1.3; speechSynthesis.cancel(); speechSynthesis.speak(u); lastSpeak = Date.now(); } catch (e) { } }
let actx;
function beep(f = 880, d = 0.12) { try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); const o = actx.createOscillator(), g = actx.createGain(); o.frequency.value = f; g.gain.value = 0.15; o.connect(g); g.connect(actx.destination); o.start(); g.gain.exponentialRampToValueAtTime(0.0001, actx.currentTime + d); o.stop(actx.currentTime + d); } catch (e) { } }
function vibrate(p) { try { navigator.vibrate && navigator.vibrate(p); } catch (e) { } }

// ================= storage =================
const KP = 'fc_profiles', KA = 'fc_active', KD = id => 'fc_data_' + id;
// Safe localStorage access: never throws (private mode / blocked storage / quota)
const LS = (() => {
  let ls = null, ok = false;
  try { ls = window.localStorage; const t = '__fc_test__'; ls.setItem(t, '1'); ls.removeItem(t); ok = true; } catch (e) { ok = false; }
  const mem = new Map(); // in-memory fallback so the app still works this session
  return {
    ok,
    get(k) { try { return ok ? ls.getItem(k) : (mem.has(k) ? mem.get(k) : null); } catch (e) { return null; } },
    set(k, v) { if (!ok) { mem.set(k, v); return true; } try { ls.setItem(k, v); return true; } catch (e) { return false; } },
    del(k) { try { ok ? ls.removeItem(k) : mem.delete(k); } catch (e) { } },
    bytes() { if (!ok) return 0; let t = 0; try { for (let i = 0; i < ls.length; i++) { const k = ls.key(i); t += (k.length + (ls.getItem(k) || '').length) * 2; } } catch (e) { } return t; },
  };
})();
function parseJSON(txt) { try { return JSON.parse(txt); } catch (e) { return null; } }
const Store = {
  profiles() { const a = parseJSON(LS.get(KP)); return Array.isArray(a) ? a.map(sanitizeProfileEntry).filter(Boolean) : []; },
  setProfiles(p) { return LS.set(KP, JSON.stringify(p)); },
  active() { const id = LS.get(KA); return isId(id) ? id : null; },
  setActive(id) { isId(id) ? LS.set(KA, id) : LS.del(KA); },
  load(id) { if (!isId(id)) return null; const d = sanitizeData(parseJSON(LS.get(KD(id)))); if (d) d.id = id; return d; },
  save() {
    if (!D) return true;
    const ok = LS.set(KD(D.id), JSON.stringify(D));
    if (!ok) { toast('⚠️ Storage full — delete old photos or export a backup', 4000); return false; }
    const ps = Store.profiles(); const i = ps.findIndex(p => p.id === D.id);
    const entry = { id: D.id, name: D.profile?.name || 'New user', avatar: D.profile?.thumb || '' };
    i >= 0 ? ps[i] = entry : ps.push(entry); Store.setProfiles(ps); return true;
  },
  remove(id) { LS.del(KD(id)); Store.setProfiles(Store.profiles().filter(p => p.id !== id)); if (Store.active() === id) Store.setActive(null); },
};

// ================= data validation (everything loaded or imported passes through here) =================
const isId = v => typeof v === 'string' && /^[a-z0-9]{1,16}$/.test(v);
const IMG_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
const safeImg = v => (typeof v === 'string' && v.length < 2e6 && IMG_RE.test(v)) ? v : '';
const sStr = (v, max = 60) => typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, max) : '';
const sNum = (v, a, b, def) => { const n = Number(v); return Number.isFinite(n) && n >= a && n <= b ? n : def; };
const sInt = (v, a, b, def) => Math.round(sNum(v, a, b, def));
const sEnum = (v, list, def) => list.includes(String(v)) ? String(v) : def;
const sDate = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(new Date(v + 'T00:00')) ? v : null;
const sArr = (v, max = 5000) => Array.isArray(v) ? v.slice(-max) : [];
function sanitizeProfileEntry(p) { if (!p || !isId(p.id)) return null; return { id: p.id, name: sStr(p.name, 30) || 'User', avatar: safeImg(p.avatar) }; }
function sanitizeProfile(p) {
  if (!p || typeof p !== 'object') return null;
  const place = sEnum(p.place, Object.keys(PLACES), 'home');
  const eqKeys = place === 'gym' ? [...Object.keys(EQUIP), 'gym'] : Object.keys(EQUIP);
  let equipment = [...new Set(sArr(p.equipment, 10).filter(e => eqKeys.includes(e)))]; if (!equipment.length) equipment = ['none'];
  let injuries = [...new Set(sArr(p.injuries, 5).filter(e => Object.keys(INJ).includes(e)))]; if (!injuries.length) injuries = ['none'];
  if (injuries.length > 1) injuries = injuries.filter(i => i !== 'none');
  return {
    name: sStr(p.name, 30).trim() || 'User', gender: sEnum(p.gender, ['male', 'female', 'other'], 'other'),
    age: sInt(p.age, 12, 90, 25), height: sNum(p.height, 120, 230, 170), weight: sNum(p.weight, 30, 300, 70), target: sNum(p.target, 0, 300, 0),
    goal: sEnum(p.goal, Object.keys(GOALS), 'health'), place, equipment, level: sInt(p.level, 1, 3, 1), days: sInt(p.days, 2, 6, 3),
    minutes: sInt(p.minutes, 15, 120, 45), injuries, diet: sInt(p.diet, 0, 3, 1), cuisine: sEnum(p.cuisine, Object.keys(CUISINE), 'mixed'),
    meals: sInt(p.meals, 3, 5, 4), allergies: [...new Set(sArr(p.allergies, 5).filter(a => Object.keys(ALLERGY).includes(a)))],
    photo: safeImg(p.photo), thumb: safeImg(p.thumb),
  };
}
function sanitizePlan(pl, profile) {
  try {
    if (!pl || typeof pl !== 'object' || !pl.week) throw 0;
    const week = {};
    for (let d = 0; d < 7; d++) {
      const x = pl.week[d];
      if (!x || x.type !== 'train') { week[d] = { type: 'rest' }; continue; }
      const items = sArr(x.items, 12).filter(it => it && exById(it.id)).map(it => {
        const ex = exById(it.id), o = { id: ex.id, sets: sInt(it.sets, 1, 8, 3), rest: sInt(it.rest, 0, 600, 60) };
        if (ex.unit === 'time') o.secs = sInt(it.secs, 5, 3600, 30); else o.reps = sInt(it.reps, 1, 200, 10);
        return o;
      });
      week[d] = items.length ? { type: 'train', title: sStr(x.title, 60) || 'Workout', items } : { type: 'rest' };
    }
    if (!Object.values(week).some(w => w.type === 'train')) throw 0;
    return { seed: sInt(pl.seed, 0, 1e9, 1), created: sNum(pl.created, 0, 9e15, Date.now()), week };
  } catch (e) { return profile ? generatePlan(profile) : null; }
}
function sanitizeData(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const profile = sanitizeProfile(raw.profile);
  const prog = {}; if (raw.prog && typeof raw.prog === 'object') for (const ex of EXERCISES) if (Object.prototype.hasOwnProperty.call(raw.prog, ex.id)) prog[ex.id] = sInt(raw.prog[ex.id], 0, 6, 0);
  const setRes = r => ({ reps: sInt(r?.reps, 0, 10000, 0), good: sInt(r?.good, 0, 10000, 0), tracked: !!r?.tracked, secs: sInt(r?.secs, 0, 86400, 0), kg: sNum(r?.kg, 0, 1000, null) });
  return {
    id: isId(raw.id) ? raw.id : uid(),
    created: sNum(raw.created, 1e12, Date.now() + DAY, Date.now()),
    profile,
    plan: profile ? sanitizePlan(raw.plan, profile) : null,
    sessions: sArr(raw.sessions, 3000).filter(x => x && sDate(x.date)).map(x => ({ id: isId(x.id) ? x.id : uid(), date: x.date, title: sStr(x.title, 80) || 'Workout',
      duration: sInt(x.duration, 0, 86400, 0), reps: sInt(x.reps, 0, 100000, 0), form: x.form == null ? null : sInt(x.form, 0, 100, null),
      items: sArr(x.items, 15).filter(i => i && exById(i.id)).map(i => ({ id: i.id, sets: sArr(i.sets, 10).map(setRes) })) })),
    photos: sArr(raw.photos, 300).filter(x => x && sDate(x.date) && safeImg(x.img)).map(x => ({ id: isId(x.id) ? x.id : uid(), date: x.date, img: x.img,
      kg: sNum(x.kg, 25, 300, null), waist: sNum(x.waist, 30, 250, null), note: sStr(x.note, 80) })),
    weights: sArr(raw.weights, 2000).filter(x => x && sDate(x.date) && sNum(x.kg, 25, 300, null) != null).map(x => ({ date: x.date, kg: +x.kg, waist: sNum(x.waist, 30, 250, null) })),
    prog, dietSeed: sInt(raw.dietSeed, 1, 1e6, 1), settings: { voice: raw.settings?.voice !== false },
  };
}
let D = null; // active user's data
function newData() { return { id: uid(), created: Date.now(), profile: null, plan: null, sessions: [], photos: [], weights: [], prog: {}, dietSeed: 1, settings: { voice: true } }; }

// ================= labels =================
const GOALS = {
  fat_loss: { ic: '🔥', t: 'Lose fat', s: 'Burn fat, get lean' },
  muscle: { ic: '💪', t: 'Build muscle', s: 'Gain size & shape' },
  strength: { ic: '🏋️', t: 'Get stronger', s: 'Lift heavier' },
  tone: { ic: '✨', t: 'Tone & define', s: 'Lean & fit look' },
  stamina: { ic: '🫀', t: 'Improve stamina', s: 'Endurance & cardio' },
  health: { ic: '🌿', t: 'Stay healthy', s: 'Move well, feel good' },
};
const PLACES = {
  home: { ic: '🏠', t: 'Home workout', s: 'Train in your room' },
  gym: { ic: '🏢', t: 'Gym', s: 'Full equipment' },
  outdoor: { ic: '🌳', t: 'Outdoor / Park', s: 'Ground, bars, open space' },
  hotel: { ic: '🧳', t: 'Travel / Hotel', s: 'Small space, minimal kit' },
};
const EQUIP = {
  none: { ic: '🙌', t: 'No equipment', s: 'Bodyweight only' },
  dumbbells: { ic: '🏋️', t: 'Dumbbells', s: 'Any weight' },
  bands: { ic: '➰', t: 'Resistance bands', s: 'Loop or handle' },
  pullupbar: { ic: '🪜', t: 'Pull-up bar', s: 'Door / park bar' },
  kettlebell: { ic: '🔔', t: 'Kettlebell', s: '' },
  bench: { ic: '🪑', t: 'Bench', s: 'Flat/adjustable' },
};
const LEVELS = { 1: { ic: '🌱', t: 'Beginner', s: 'New or returning' }, 2: { ic: '⚡', t: 'Intermediate', s: '6+ months training' }, 3: { ic: '🏆', t: 'Advanced', s: '2+ years training' } };
const INJ = { knee: { ic: '🦵', t: 'Knee pain' }, back: { ic: '🧍', t: 'Lower back' }, shoulder: { ic: '🤷', t: 'Shoulder' }, none: { ic: '✅', t: 'None' } };
const DIETS = { 0: { ic: '🌱', t: 'Vegan', s: 'No animal products' }, 1: { ic: '🥛', t: 'Vegetarian', s: 'Dairy ok, no eggs' }, 2: { ic: '🥚', t: 'Eggetarian', s: 'Veg + eggs' }, 3: { ic: '🍗', t: 'Non-veg', s: 'Chicken, fish, eggs' } };
const CUISINE = { indian: { ic: '🍛', t: 'Indian' }, global: { ic: '🥗', t: 'Global' }, mixed: { ic: '🌍', t: 'Mix of both' } };
const ALLERGY = { dairy: { ic: '🥛', t: 'Dairy / lactose' }, nuts: { ic: '🥜', t: 'Nuts / peanuts' }, gluten: { ic: '🌾', t: 'Gluten / wheat' }, soy: { ic: '🫘', t: 'Soy' } };

// ================= plan generator =================
const TEMPLATES = {
  FB_A: { t: 'Full Body A', p: ['squat', 'push_h', 'pull_h', 'hinge', 'push_v', 'core', 'biceps', 'lunge'] },
  FB_B: { t: 'Full Body B', p: ['lunge', 'push_v', 'pull_v', 'glutes', 'push_h', 'core', 'triceps', 'shoulders'] },
  FB_C: { t: 'Full Body C', p: ['hinge', 'push_h', 'pull_h', 'squat', 'shoulders', 'core', 'glutes', 'biceps'] },
  UPPER: { t: 'Upper Body', p: ['push_h', 'pull_v', 'push_v', 'pull_h', 'biceps', 'triceps', 'shoulders', 'core'] },
  LOWER: { t: 'Lower Body + Core', p: ['squat', 'hinge', 'lunge', 'glutes', 'core', 'hinge', 'core'] },
  PUSH: { t: 'Push (Chest·Shoulders·Triceps)', p: ['push_h', 'push_v', 'push_h', 'shoulders', 'triceps', 'core', 'triceps'] },
  PULL: { t: 'Pull (Back·Biceps)', p: ['pull_v', 'pull_h', 'pull_h', 'biceps', 'shoulders', 'core', 'biceps'] },
  LEGS: { t: 'Legs & Glutes', p: ['squat', 'hinge', 'lunge', 'glutes', 'core', 'squat'] },
};
const SCHEDULE = { 2: [0, 3], 3: [0, 2, 4], 4: [0, 1, 3, 4], 5: [0, 1, 2, 3, 4], 6: [0, 1, 2, 3, 4, 5] };
const SPLITS = { 2: ['FB_A', 'FB_B'], 3: ['FB_A', 'FB_B', 'FB_C'], 4: ['UPPER', 'LOWER', 'UPPER', 'LOWER'], 5: ['PUSH', 'PULL', 'LEGS', 'UPPER', 'LOWER'], 6: ['PUSH', 'PULL', 'LEGS', 'PUSH', 'PULL', 'LEGS'] };
const FALLBACK = { pull_v: ['pull_h'], pull_h: ['pull_v'], push_v: ['shoulders', 'push_h'], shoulders: ['push_v'], biceps: ['pull_h'], triceps: ['push_h'], glutes: ['hinge', 'squat'], hinge: ['glutes'], lunge: ['glutes', 'hinge', 'squat'], squat: ['glutes'], cardio: [], core: [] };
const SCHEME = { // base reps, sets, rest(sec)
  fat_loss: { reps: 12, sets: 3, rest: 45 }, muscle: { reps: 10, sets: 3, rest: 75 }, strength: { reps: 6, sets: 4, rest: 120 },
  tone: { reps: 12, sets: 3, rest: 50 }, stamina: { reps: 15, sets: 3, rest: 30 }, health: { reps: 10, sets: 2, rest: 60 },
};

function equipSet(p) { return p.place === 'gym' ? new Set(['none', 'dumbbells', 'bands', 'pullupbar', 'kettlebell', 'bench', 'gym']) : new Set(['none', ...(p.equipment || [])]); }
function prescribe(ex, p) {
  const sc = SCHEME[p.goal] || SCHEME.health, lv = p.level;
  let sets = sc.sets + (lv === 3 ? 1 : 0);
  let rest = sc.rest, reps = sc.reps;
  if (!ex.weighted && ['strength', 'muscle'].includes(p.goal)) reps = Math.max(reps, 10) + (p.goal === 'muscle' ? 2 : 0); // bodyweight needs more reps
  if (ex.pattern === 'core') { reps = 12; rest = Math.min(rest, 45); }
  if (ex.pattern === 'cardio') { reps = [0, 30, 40, 50][lv]; rest = 30; sets = Math.min(sets, 3); }
  const item = { id: ex.id, sets, rest };
  if (ex.unit === 'time') item.secs = ex.pattern === 'cardio' ? [0, 30, 40, 50][lv] : ex.id === 'treadmill' ? 600 : ex.id === 'rower' ? 300 : [0, 25, 40, 60][lv];
  else item.reps = reps;
  if (['treadmill', 'rower'].includes(ex.id)) item.sets = 1;
  return item;
}
function exSeconds(ex, it, bonus = 0) {
  const work = ex.unit === 'time' ? (it.secs + bonus * 5) : (it.reps + bonus) * (ex.tempo || 3);
  return it.sets * work + (it.sets - 1) * it.rest + 40; // +40s setup/transition
}
function pickExercise(pattern, p, used, r) {
  const eq = equipSet(p), inj = p.injuries || [];
  const ok = (ex, maxL) => ex.pattern === pattern && ex.req.every(q => eq.has(q)) && !ex.avoid.some(a => inj.includes(a)) && ex.lvl <= maxL && !used.has(ex.id);
  let maxL = p.level === 1 ? 1 : p.level === 2 ? 2 : 3;
  let c = EXERCISES.filter(e => ok(e, maxL));
  if (!c.length) c = EXERCISES.filter(e => ok(e, 3));
  if (!c.length) return null;
  const score = e => (e.track ? 3 : 0) + (e.lvl === p.level ? 2 : 0) + (p.place === 'gym' && e.req.includes('gym') ? 2.5 : 0) + (p.place === 'gym' && !e.req.length ? -2 : 0) + (e.weighted && eq.has('dumbbells') ? 1 : 0) + r() * 2.2;
  c.sort((a, b) => score(b) - score(a));
  return c[0];
}
function generatePlan(p, seed = Date.now() % 100000) {
  const r = rng(seed); const days = clamp(p.days, 2, 6);
  const sched = SCHEDULE[days], split = SPLITS[days];
  const budget = p.minutes * 60 - 5 * 60 - 3 * 60; // minus warm-up & cool-down
  const week = {};
  for (let d = 0; d < 7; d++) week[d] = { type: 'rest' };
  sched.forEach((wd, i) => {
    const tpl = TEMPLATES[split[i]]; let patterns = [...tpl.p];
    if (['fat_loss', 'stamina', 'tone', 'health'].includes(p.goal)) patterns.splice(Math.min(4, patterns.length), 0, 'cardio');
    if (['fat_loss', 'stamina'].includes(p.goal)) patterns.push('cardio');
    const used = new Set(); const items = []; let total = 0;
    for (const pat of patterns) {
      let ex = pickExercise(pat, p, used, r);
      if (!ex) for (const f of FALLBACK[pat] || []) { ex = pickExercise(f, p, used, r); if (ex) break; }
      if (!ex) continue;
      const it = prescribe(ex, p); const t = exSeconds(ex, it);
      if (items.length >= 3 && total + t > budget) continue;
      used.add(ex.id); items.push(it); total += t;
      if (items.length >= 9) break;
    }
    week[wd] = { type: 'train', title: tpl.t, items };
  });
  return { seed, created: Date.now(), week };
}
const exById = id => EXERCISES.find(e => e.id === id);
function dayMinutes(day) { if (!day || day.type !== 'train') return 0; return Math.round((day.items.reduce((t, it) => t + exSeconds(exById(it.id), it, D.prog[it.id] || 0), 0) + 480) / 60); }

// ================= nutrition =================
function bmi(p) { return p.weight / Math.pow(p.height / 100, 2); }
function nutrition(p) {
  const w = p.weight, h = p.height, a = p.age;
  const bmr = 10 * w + 6.25 * h - 5 * a + (p.gender === 'male' ? 5 : p.gender === 'female' ? -161 : -78);
  const act = { 2: 1.375, 3: 1.45, 4: 1.55, 5: 1.62, 6: 1.7 }[p.days] || 1.45;
  const tdee = bmr * act;
  const adj = { fat_loss: -0.2, muscle: 0.1, strength: 0.08, tone: -0.1, stamina: 0, health: 0 }[p.goal] || 0;
  let kcal = Math.round(tdee * (1 + adj) / 10) * 10; kcal = Math.max(kcal, Math.round(bmr * 1.05 / 10) * 10);
  const leanW = bmi(p) > 30 ? (p.target || w * 0.85) : w;
  const pk = { fat_loss: 2.0, muscle: 1.8, strength: 1.8, tone: 1.8, stamina: 1.5, health: 1.4 }[p.goal] || 1.6;
  const protein = Math.round(leanW * pk);
  const fat = Math.round(Math.max(w * 0.8, kcal * 0.25 / 9));
  const carbs = Math.max(50, Math.round((kcal - protein * 4 - fat * 9) / 4));
  return { bmr: Math.round(bmr), tdee: Math.round(tdee), kcal, protein, fat, carbs, water: Math.round(w * 0.035 * 10) / 10 };
}
const SLOTS = { 3: [['breakfast', .3], ['lunch', .4], ['dinner', .3]], 4: [['breakfast', .25], ['lunch', .35], ['snack', .12], ['dinner', .28]], 5: [['breakfast', .22], ['snack', .1], ['lunch', .3], ['snack', .13], ['dinner', .25]] };
const SLOT_LABEL = { breakfast: 'Breakfast', lunch: 'Lunch', snack: 'Snack', dinner: 'Dinner' };
function mealPlan(p, dayIdx, seed) {
  const n = nutrition(p), slots = SLOTS[p.meals] || SLOTS[4], r = rng(seed * 31 + dayIdx * 7 + 3);
  const allowed = list => {
    let l = list.filter(m => m.d <= p.diet && !m.tags.some(t => (p.allergies || []).includes(t)));
    const cu = p.cuisine === 'mixed' ? l : l.filter(m => m.cu === p.cuisine);
    return cu.length >= 2 ? cu : l;
  };
  const usedToday = new Set();
  const out = slots.map(([slot, share], si) => {
    let list = allowed(MEALS[slot]).filter(m => !usedToday.has(m.n)); if (!list.length) list = allowed(MEALS[slot]);
    if (!list.length) return { slot, item: null };
    const a = list[Math.floor(r() * list.length)], b = list[Math.floor(r() * list.length)];
    const pd = m => m.p / m.kcal; const highP = ['fat_loss', 'muscle', 'strength', 'tone'].includes(p.goal);
    const item = highP ? (pd(a) >= pd(b) ? a : b) : a; usedToday.add(item.n);
    const target = n.kcal * share; const portion = clamp(Math.round(target / item.kcal * 4) / 4, 0.5, 2.5);
    return { slot, item, portion, kcal: Math.round(item.kcal * portion), p: Math.round(item.p * portion), c: Math.round(item.c * portion), f: Math.round(item.f * portion) };
  });
  const tot = out.reduce((t, m) => ({ kcal: t.kcal + (m.kcal || 0), p: t.p + (m.p || 0), c: t.c + (m.c || 0), f: t.f + (m.f || 0) }), { kcal: 0, p: 0, c: 0, f: 0 });
  return { meals: out, tot, n };
}
function proteinBoost(p) {
  return { 0: 'extra tofu (100 g ≈ 14 g protein), soya chunks (30 g ≈ 15 g) or a plant protein shake', 1: 'extra paneer (100 g ≈ 18 g), Greek yogurt (150 g ≈ 15 g) or a whey shake', 2: '2 extra egg whites + 1 egg (≈ 13 g) or a whey shake', 3: 'extra 100 g chicken breast (≈ 31 g) or fish' }[p.diet];
}
const TIPS = {
  fat_loss: ['Walk 8–10k steps daily — it burns more than you think.', 'Fill half your plate with vegetables to stay full on fewer calories.', 'Protein at every meal protects muscle while you lose fat.', 'Avoid liquid calories: sugary chai, juices, soft drinks.', 'Sleep 7–8 h — poor sleep raises hunger hormones.'],
  muscle: ['Progressive overload: add a rep or a little weight every week.', 'Eat protein within 2 hours after training.', 'Sleep is when muscle grows — aim for 8 h.', 'Control the lowering phase (2–3 sec) for more growth.', 'Don’t skip legs — they drive overall growth hormones.'],
  strength: ['Rest 2–3 min between heavy sets.', 'Brace your core before every rep.', 'Quality over ego — perfect reps build real strength.', 'Track your weights each session.', 'Deload every 6–8 weeks.'],
  tone: ['Toning = building a little muscle + losing a little fat.', 'Keep rest short to raise heart rate.', 'Consistency beats intensity — show up.', 'Hit your protein target daily.', 'Add a 20 min walk after dinner.'],
  stamina: ['Breathe rhythmically — exhale on effort.', 'Increase total workout time by ~10% per week.', 'Hydrate before you feel thirsty.', 'Mix steady cardio with short intervals.', 'Carbs are your fuel — don’t fear them.'],
  health: ['Any movement is better than none.', 'Stretch 5 min after waking up.', 'Drink a glass of water first thing in the morning.', 'Stand up and move every 45 minutes.', 'Aim for 150 min of activity per week.'],
};

// ================= wizard =================
let W = null; // draft profile
function startWizard(existing) {
  W = existing ? JSON.parse(JSON.stringify(existing)) : { name: '', gender: '', age: '', height: '', weight: '', target: '', goal: '', place: '', equipment: [], level: 0, days: 3, minutes: 45, injuries: [], diet: -1, cuisine: 'indian', meals: 4, allergies: [], photo: '', thumb: '' };
  W._step = 0; W._edit = !!existing; renderWizard();
}
function tile(key, val, o, multi) {
  const on = multi ? (W[key] || []).includes(val) : String(W[key]) === String(val);
  return `<button class="choice ${on ? 'on' : ''}" data-${multi ? 'toggle' : 'set'}="${key}" data-val="${val}"><div class="ic">${o.ic}</div><b>${o.t}</b>${o.s ? `<span>${o.s}</span>` : ''}</button>`;
}
const tiles = (key, obj, multi) => `<div class="choices">${Object.entries(obj).map(([k, o]) => tile(key, k, o, multi)).join('')}</div>`;
function wizSteps() {
  const s = [
    { id: 'hello', v: () => W.name.trim() ? null : 'Please enter your name', h: () => `
      <div class="center stack" style="padding-top:10px"><div style="font-size:46px">💪</div><h1>${W._edit ? 'Update your profile' : 'Hey! I’m your AI trainer'}</h1>
      <p class="mute">${W._edit ? 'Change anything — I’ll rebuild your plan.' : 'Answer a few questions and I’ll build your personal workout & diet plan. I’ll watch your form through the camera — all on your device, nothing uploaded.'}</p></div>
      <div class="card stack"><div><label class="f">Your name</label><input type="text" data-bind="name" value="${esc(W.name)}" placeholder="e.g. Rahul" maxlength="30"></div>
      <div><label class="f">Your photo (optional — used as your avatar & day-1 progress photo)</label>
      <label class="photo-drop row" style="justify-content:center"><div class="avatar lg">${safeImg(W.photo) ? `<img src="${esc(W.photo)}" alt="">` : '📷'}</div><input type="file" accept="image/*" data-photo="wiz" hidden><span class="mute small">Tap to ${W.photo ? 'change' : 'add'} photo</span></label></div></div>` },
    { id: 'body', v: () => !W.gender ? 'Select gender' : !(+W.age >= 12 && +W.age <= 90) ? 'Enter a valid age (12–90)' : !(+W.height >= 120 && +W.height <= 230) ? 'Enter height in cm (120–230)' : !(+W.weight >= 30 && +W.weight <= 250) ? 'Enter weight in kg (30–250)' : (W.target !== '' && +W.target && !(+W.target >= 30 && +W.target <= 250)) ? 'Target weight should be 30–250 kg (or leave empty)' : null, h: () => `
      <h2>About your body</h2><p class="mute small">Used to calculate calories and protein.</p>
      <div class="seg">${['male', 'female', 'other'].map(g => `<button class="${W.gender === g ? 'on' : ''}" data-set="gender" data-val="${g}">${{ male: '♂ Male', female: '♀ Female', other: 'Other' }[g]}</button>`).join('')}</div>
      <div class="grid2"><div><label class="f">Age</label><input type="number" inputmode="numeric" min="12" max="90" data-bind="age" value="${esc(W.age)}" placeholder="25"></div>
      <div><label class="f">Height (cm)</label><input type="number" inputmode="decimal" min="120" max="230" data-bind="height" value="${esc(W.height)}" placeholder="170"></div>
      <div><label class="f">Weight (kg)</label><input type="number" inputmode="decimal" min="30" max="250" data-bind="weight" value="${esc(W.weight)}" placeholder="70"></div>
      <div><label class="f">Target weight (kg, optional)</label><input type="number" inputmode="decimal" min="30" max="250" data-bind="target" value="${esc(W.target || '')}" placeholder="65"></div></div>
      <p class="tiny mute">Height tip: 5 ft 6 in ≈ 168 cm · 5 ft 10 in ≈ 178 cm</p>` },
    { id: 'goal', v: () => W.goal ? null : 'Pick a goal', h: () => `<h2>What’s your main goal?</h2>${tiles('goal', GOALS)}` },
    { id: 'place', v: () => W.place ? null : 'Pick where you’ll train', h: () => `<h2>How do you want to train?</h2>${tiles('place', PLACES)}` },
  ];
  if (W.place !== 'gym') s.push({ id: 'equip', v: () => W.equipment.length ? null : 'Select your equipment (or “No equipment”)', h: () => `
      <h2>What equipment do you have?</h2><p class="mute small">Select all that apply.</p>${tiles('equipment', EQUIP, true)}` });
  s.push(
    { id: 'level', v: () => W.level ? null : 'Pick your level', h: () => `<h2>Your experience</h2>${tiles('level', LEVELS)}
      <div class="card stack"><div><label class="f">Workout days per week: <b class="acc">${W.days}</b></label>
      <div class="seg">${[2, 3, 4, 5, 6].map(n => `<button class="${W.days == n ? 'on' : ''}" data-set="days" data-val="${n}" data-num>${n}</button>`).join('')}</div></div>
      <div><label class="f">Time per session</label><div class="seg">${[20, 30, 45, 60, 75].map(n => `<button class="${W.minutes == n ? 'on' : ''}" data-set="minutes" data-val="${n}" data-num>${n} min</button>`).join('')}</div></div></div>` },
    { id: 'inj', v: () => W.injuries.length ? null : 'Select any limitations (or “None”)', h: () => `<h2>Any pain or injuries?</h2><p class="mute small">I’ll avoid exercises that stress these areas.</p>${tiles('injuries', INJ, true)}` },
    { id: 'diet', v: () => W.diet >= 0 ? null : 'Pick your food preference', h: () => `<h2>Your food preference</h2>${tiles('diet', DIETS)}
      <div class="card stack"><div><label class="f">Cuisine</label><div class="seg">${Object.entries(CUISINE).map(([k, o]) => `<button class="${W.cuisine === k ? 'on' : ''}" data-set="cuisine" data-val="${k}">${o.ic} ${o.t}</button>`).join('')}</div></div>
      <div><label class="f">Meals per day</label><div class="seg">${[3, 4, 5].map(n => `<button class="${W.meals == n ? 'on' : ''}" data-set="meals" data-val="${n}" data-num>${n} meals</button>`).join('')}</div></div></div>
      <h3>Allergies / avoid</h3>${tiles('allergies', ALLERGY, true)}` },
    { id: 'sum', h: () => { const P = { ...W, age: +W.age, height: +W.height, weight: +W.weight, level: +W.level, diet: +W.diet }; const n = nutrition(P); const b = bmi(P);
      return `<h2>Your plan is ready to build 🚀</h2>
      <div class="card hero stack"><div class="row"><div class="avatar">${safeImg(W.photo) ? `<img src="${esc(W.photo)}" alt="">` : esc(W.name[0] || '?').toUpperCase()}</div><div><b style="font-size:18px">${esc(W.name)}</b><div class="small mute">${GOALS[W.goal].ic} ${GOALS[W.goal].t} · ${PLACES[W.place].t}</div></div></div>
      <div class="grid3"><div class="stat"><b>${b.toFixed(1)}</b><span>BMI</span></div><div class="stat"><b>${n.kcal}</b><span>kcal/day</span></div><div class="stat"><b>${n.protein}g</b><span>protein</span></div></div>
      <p class="small mute">${W.days} days/week · ${W.minutes} min · ${LEVELS[W.level].t} · ${DIETS[W.diet].t} (${CUISINE[W.cuisine].t})</p></div>
      <p class="tiny mute">FitCoach gives general fitness guidance, not medical advice. If you have a health condition, check with a doctor before starting.</p>`; } },
  );
  return s;
}
function renderWizard() {
  nav(false);
  const steps = wizSteps(); W._step = clamp(W._step, 0, steps.length - 1);
  const st = steps[W._step], last = W._step === steps.length - 1;
  app.innerHTML = `<div class="wiz-top"><div class="row between" style="max-width:760px;margin:0 auto"><button class="btn ghost sm" data-act="wizBack">${W._step === 0 ? '✕' : '←'}</button><span class="small mute">Step ${W._step + 1} of ${steps.length}</span><span style="width:40px"></span></div>
    <div class="bar" style="margin:10px auto 0;max-width:760px"><i style="width:${(W._step + 1) / steps.length * 100}%"></i></div></div>
    <div class="wrap stack" style="padding-bottom:120px">${st.h()}</div>
    <div class="wiz-foot"><div class="row"><button class="btn block" data-act="wizNext">${last ? (W._edit ? 'Save & rebuild plan' : 'Create my plan 🚀') : 'Continue'}</button></div></div>`;
  window.scrollTo(0, 0);
}
function finishWizard() {
  const p = { ...W, age: +W.age, height: +W.height, weight: +W.weight, target: +W.target || 0, level: +W.level, diet: +W.diet, days: +W.days, minutes: +W.minutes, meals: +W.meals };
  if (p.place === 'gym') p.equipment = ['dumbbells', 'bands', 'pullupbar', 'kettlebell', 'bench', 'gym'];
  const prof = sanitizeProfile(p);
  if (!D) D = newData();
  const first = !D.profile; D.profile = prof;
  D.plan = generatePlan(prof);
  if (first) {
    D.weights.push({ date: dkey(), kg: prof.weight });
    if (prof.photo) D.photos.push({ id: uid(), date: dkey(), img: prof.photo, kg: prof.weight, note: 'Day 1' });
  }
  Store.save(); Store.setActive(D.id); W = null; TAB = 'home'; render(); toast(first ? '🎉 Your plan is ready!' : '✅ Profile updated, plan rebuilt');
}

// ================= main views =================
let TAB = 'home', SEL_DAY = wday(), DIET_DAY = wday();
function nav(show) {
  let n = $('nav.tabs');
  if (!show) { n?.remove(); return; }
  if (!n) { n = document.createElement('nav'); n.className = 'tabs'; document.body.appendChild(n); }
  const t = [['home', '🏠', 'Home'], ['workout', '🏋️', 'Workout'], ['diet', '🥗', 'Diet'], ['progress', '📈', 'Progress'], ['profile', '👤', 'Me']];
  n.innerHTML = t.map(([k, i, l]) => `<button class="${TAB === k ? 'on' : ''}" data-tab="${k}"><span class="i">${i}</span>${l}</button>`).join('');
}
function avatar(p, cls = '') { const im = safeImg(p?.photo); return `<div class="avatar ${cls}">${im ? `<img src="${esc(im)}" alt="">` : esc((p?.name || '?')[0] || '?').toUpperCase()}</div>`; }
function sessionsOn(k) { return D.sessions.filter(s => s.date === k); }
function streak() {
  let s = 0; const today = new Date();
  for (let i = 0; i < 400; i++) {
    const d = new Date(today - i * DAY), k = dkey(d), plan = D.plan.week[wday(d)];
    if (new Date(k).getTime() < new Date(dkey(D.created)).getTime()) break;
    if (sessionsOn(k).length) s++;
    else if (plan.type === 'rest' || i === 0) continue;
    else break;
  }
  return s;
}
function weekNo() { return Math.floor((Date.now() - D.created) / (7 * DAY)) + 1; }
function photoDue() { const last = D.photos[D.photos.length - 1]; return !last || (Date.now() - new Date(last.date + 'T00:00').getTime()) >= 7 * DAY; }

function render() {
  try { renderInner(); } catch (err) { renderCrash(err); }
}
function renderCrash(err) {
  console.error(err); nav(false);
  app.innerHTML = `<div class="wrap stack" style="padding-top:40px"><div class="center"><div style="font-size:44px">🛠️</div><h2>Something went wrong</h2>
    <p class="mute small">Your saved data is not lost. Try reloading. If it keeps happening, export a backup and reset this profile.</p></div>
    <button class="btn block" data-act="reload">Reload app</button>
    ${D ? '<button class="btn ghost block" data-act="exportData">💾 Export backup</button><button class="btn danger block" data-act="resetPlan">Rebuild plan</button>' : ''}
    <button class="btn ghost block" data-act="switchUser">Switch person</button>
    <p class="tiny mute center">${esc(String(err && err.message || err).slice(0, 160))}</p></div>`;
}
function renderInner() {
  if (W) return renderWizard();
  if (!D) return renderPicker();
  if (!D.profile) return startWizard();
  if (!D.plan) { D.plan = generatePlan(D.profile); Store.save(); }
  nav(true);
  const v = { home: viewHome, workout: viewWorkout, diet: viewDiet, progress: viewProgress, profile: viewProfile }[TAB] || viewHome;
  app.innerHTML = `<div class="wrap stack">${v()}</div>`;
  if (TAB === 'progress') drawWeightChart();
}
function renderPicker() {
  nav(false); const ps = Store.profiles();
  if (!ps.length) { D = newData(); return startWizard(); }
  app.innerHTML = `<div class="wrap stack" style="padding-top:40px"><div class="center"><div style="font-size:44px">💪</div><h1>Who’s training today?</h1><p class="mute">Each person gets their own plan, diet & progress on this device.</p></div>
    <div class="profile-pick">${ps.map(p => `<button class="choice" data-act="pickProfile" data-id="${esc(p.id)}">${p.avatar ? `<div class="avatar"><img src="${esc(p.avatar)}" alt=""></div>` : `<div class="avatar">${esc(p.name[0] || '?').toUpperCase()}</div>`}<b>${esc(p.name)}</b></button>`).join('')}
    <button class="choice" data-act="newProfile"><div class="avatar" style="border-style:dashed">＋</div><b>Add person</b></button></div></div>`;
}

function viewHome() {
  const p = D.profile, today = D.plan.week[wday()], tk = dkey(), doneToday = sessionsOn(tk).length > 0, n = nutrition(p);
  const weekStart = new Date(); weekStart.setHours(0, 0, 0, 0); weekStart.setDate(weekStart.getDate() - wday());
  const thisWeek = D.sessions.filter(s => new Date(s.date + 'T00:00') >= new Date(dkey(weekStart) + 'T00:00')).length;
  const trainDays = Object.values(D.plan.week).filter(d => d.type === 'train').length;
  const tips = TIPS[p.goal] || TIPS.health; const tip = tips[Math.floor(Date.now() / DAY) % tips.length];
  const hr = new Date().getHours(); const hi = hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening';
  return `
  <div class="row between"><div class="row">${avatar(p)}<div><div class="small mute">${hi}</div><h2 style="margin:0">${esc(p.name)} 👋</h2></div></div><span class="pill">Week ${weekNo()}</span></div>
  ${LS.ok ? '' : `<div class="banner"><div style="font-size:24px">⚠️</div><div class="grow small"><b>Storage blocked</b><div class="mute">Private/incognito mode — progress won’t be saved after closing. Use a normal tab.</div></div></div>`}
  ${photoDue() ? `<div class="banner"><div style="font-size:28px">📸</div><div class="grow"><b>Weekly check-in due</b><div class="small mute">Upload this week’s photo & weight to track progress.</div></div><button class="btn sm" data-act="checkin">Add</button></div>` : ''}
  <div class="card hero stack">
    ${today.type === 'train' ? `
      <div class="row between"><span class="pill acc">TODAY</span>${doneToday ? '<span class="pill" style="color:var(--good)">✓ Completed</span>' : ''}</div>
      <div><h2 style="margin:0">${today.title}</h2><div class="mute small">${today.items.length} exercises · ~${dayMinutes(today)} min · ${today.items.filter(i => exById(i.id).track).length} AI-tracked 📷</div></div>
      <button class="btn block" data-act="startDay" data-day="${wday()}">${doneToday ? 'Train again' : '▶ Start workout'}</button>`
      : `<span class="pill">REST DAY</span><h2 style="margin:0">Recover & recharge 🧘</h2><p class="mute small">Light 20–30 min walk + stretching. Muscles grow on rest days!</p>
      <button class="btn ghost block" data-act="freePractice">📷 Free practice with camera</button>`}
  </div>
  <div class="card"><div class="row between" style="margin-bottom:10px"><h3 style="margin:0">This week</h3><span class="small mute">${thisWeek}/${trainDays} workouts</span></div>
    <div class="week">${WD.map((w, i) => { const d = new Date(weekStart); d.setDate(weekStart.getDate() + i); const k = dkey(d), pl = D.plan.week[i], done = sessionsOn(k).length;
      return `<div class="day ${pl.type === 'train' ? 'train' : 'rest'} ${i === wday() ? 'today' : ''} ${done ? 'done' : ''}" data-act="goDay" data-day="${i}">${w}<b>${d.getDate()}</b>${done ? '✓' : '<div class="dot"></div>'}</div>`; }).join('')}</div></div>
  <div class="grid3"><div class="stat"><b>🔥 ${streak()}</b><span>day streak</span></div><div class="stat"><b>${D.sessions.length}</b><span>workouts</span></div><div class="stat"><b>${D.sessions.reduce((t, s) => t + (s.reps || 0), 0)}</b><span>total reps</span></div></div>
  <div class="card stack"><div class="row between"><h3 style="margin:0">Today’s nutrition</h3><button class="btn ghost sm" data-tab="diet">Meal plan →</button></div>
    <div class="grid4"><div class="stat"><b style="font-size:17px">${n.kcal}</b><span>kcal</span></div><div class="stat"><b style="font-size:17px">${n.protein}g</b><span>protein</span></div><div class="stat"><b style="font-size:17px">${n.carbs}g</b><span>carbs</span></div><div class="stat"><b style="font-size:17px">${n.water}L</b><span>water</span></div></div></div>
  <div class="card"><div class="small acc" style="font-weight:700">💡 COACH TIP</div><p style="margin-top:4px">${tip}</p></div>`;
}

function exRow(it, i) {
  const ex = exById(it.id), b = D.prog[it.id] || 0;
  const amt = ex.unit === 'time' ? `${it.secs + b * 5}s hold` : `${it.reps + b} reps`;
  return `<div class="ex" data-act="exInfo" data-id="${ex.id}"><div class="num">${i + 1}</div><div class="grow"><b>${ex.name}</b>
    <div class="meta">${it.sets} sets × ${amt} · rest ${it.rest}s · ~${Math.round(exSeconds(ex, it, b) / 60)} min</div></div>${ex.track ? '<span class="pill cam">📷 AI</span>' : '<span class="pill">⏱</span>'}</div>`;
}
function viewWorkout() {
  const day = D.plan.week[SEL_DAY];
  return `<div class="row between"><h1>Workout plan</h1><button class="btn ghost sm" data-act="freePractice">📷 Practice</button></div>
  <div class="seg">${WD.map((w, i) => `<button class="${SEL_DAY === i ? 'on' : ''} ${D.plan.week[i].type === 'train' ? '' : 'restd'}" data-act="selDay" data-day="${i}">${w}</button>`).join('')}</div>
  ${day.type === 'train' ? `<div class="card"><div class="row between"><div><h2 style="margin:0">${day.title}</h2><div class="small mute">~${dayMinutes(day)} min incl. 5 min warm-up & 3 min cool-down</div></div></div>
    <hr class="s">${day.items.map(exRow).join('')}<hr class="s"><button class="btn block" data-act="startDay" data-day="${SEL_DAY}">▶ Start ${WD[SEL_DAY]} workout</button></div>`
    : `<div class="card center stack"><div style="font-size:40px">🧘</div><h2>Rest & recovery</h2><p class="mute">Walk 6–10k steps, stretch 10 min, sleep well. You can still do a light session if you feel great.</p></div>`}
  <div class="card stack small"><b>How sets & timing work</b><p class="mute">Each rep is done with a controlled tempo (~3 sec). Set time ≈ reps × tempo. After each set the rest timer starts automatically. Reps get +1 automatically each time you complete all sets with good form (progressive overload).</p>
  <div class="row"><button class="btn ghost sm grow" data-act="regenPlan">🔀 Shuffle exercises</button><button class="btn ghost sm grow" data-act="editProfile">⚙️ Change setup</button></div></div>`;
}

function viewDiet() {
  const p = D.profile, mp = mealPlan(p, DIET_DAY, D.dietSeed), n = mp.n;
  const pct = (a, b) => clamp(Math.round(a / b * 100), 0, 100);
  const low = mp.tot.p < n.protein * 0.9;
  return `<div class="row between"><h1>Diet plan</h1><button class="btn ghost sm" data-act="regenDiet">🔀 New meals</button></div>
  <div class="card hero stack"><div class="row between"><div><div class="small mute">Daily target · ${GOALS[p.goal].t}</div><b style="font-size:30px">${n.kcal}</b> <span class="mute">kcal</span></div><span class="pill">${DIETS[p.diet].ic} ${DIETS[p.diet].t}</span></div>
    <div class="grid3"><div class="macro"><span class="tiny mute">PROTEIN</span><br><b>${n.protein}g</b></div><div class="macro"><span class="tiny mute">CARBS</span><br><b>${n.carbs}g</b></div><div class="macro"><span class="tiny mute">FAT</span><br><b>${n.fat}g</b></div></div>
    <p class="tiny mute">Maintenance ≈ ${n.tdee} kcal (BMR ${n.bmr}). Water: ${n.water} L/day (+0.5 L on workout days).</p></div>
  <div class="seg">${WD.map((w, i) => `<button class="${DIET_DAY === i ? 'on' : ''}" data-act="dietDay" data-day="${i}">${w}</button>`).join('')}</div>
  <div class="card">${mp.meals.map(m => m.item ? `<div class="meal"><div class="row between"><span class="slot">${SLOT_LABEL[m.slot]}</span><span class="small mute">${m.kcal} kcal · ${m.p}g P</span></div>
    <b>${m.item.n}</b><div class="small mute">${m.portion === 1 ? '' : `<b class="acc">${m.portion}×</b> `}${m.item.s}${m.portion !== 1 ? ' (scaled portion)' : ''}</div></div>` : '').join('')}
    <hr class="s"><div class="row between"><b>Day total</b><span>${mp.tot.kcal} kcal</span></div>
    <div class="stack" style="margin-top:8px">
      <div class="small">Protein ${mp.tot.p} / ${n.protein} g<div class="bar"><i style="width:${pct(mp.tot.p, n.protein)}%"></i></div></div>
      <div class="small">Calories ${mp.tot.kcal} / ${n.kcal}<div class="bar"><i style="width:${pct(mp.tot.kcal, n.kcal)}%;background:var(--acc2)"></i></div></div></div>
    ${low ? `<p class="small" style="margin-top:10px">⚡ <b>Protein boost:</b> add ${proteinBoost(p)} to hit your target.</p>` : ''}</div>
  <div class="card stack small"><b>Workout-day timing</b><p class="mute">Pre-workout (60–90 min before): a carb + small protein snack, e.g. banana + curd / black coffee. Post-workout (within 2 h): a protein-rich meal from your plan.</p>
  <b>Rules that matter most</b><p class="mute">1) Hit protein daily. 2) Stay near your calorie target on average across the week. 3) Mostly whole foods, plenty of vegetables. 4) Limit fried food, sweets & sugary drinks.</p>
  <p class="tiny mute">Values are approximate. For medical conditions (diabetes, thyroid, PCOS, etc.) consult a dietitian.</p></div>`;
}

function viewProgress() {
  const ph = D.photos, first = ph[0], last = ph[ph.length - 1], w = D.weights;
  const change = w.length > 1 ? (w[w.length - 1].kg - w[0].kg) : 0;
  return `<div class="row between"><h1>Progress</h1><button class="btn sm" data-act="checkin">＋ Check-in</button></div>
  ${photoDue() ? `<div class="banner"><div style="font-size:28px">📸</div><div class="grow"><b>Time for your weekly photo</b><div class="small mute">Same place, same light, same pose each week.</div></div></div>` : ''}
  <div class="grid3"><div class="stat"><b>${esc(w.length ? w[w.length - 1].kg : D.profile.weight)}</b><span>kg now</span></div><div class="stat"><b style="color:${change <= 0 ? 'var(--good)' : 'var(--acc2)'}">${change > 0 ? '+' : ''}${change.toFixed(1)}</b><span>kg change</span></div><div class="stat"><b>${ph.length}</b><span>photos</span></div></div>
  ${ph.length >= 2 ? `<div class="card"><h3>Before vs now</h3><div class="compare"><figure><img src="${esc(first.img)}" alt=""><figcaption class="pill">${fmtDate(first.date)} · ${esc(first.kg ?? '–')}kg</figcaption></figure><figure><img src="${esc(last.img)}" alt=""><figcaption class="pill acc">${fmtDate(last.date)} · ${esc(last.kg ?? '–')}kg</figcaption></figure></div></div>` : ''}
  <div class="card"><h3>Weight trend</h3>${w.length > 1 ? '<canvas class="chart" id="wChart"></canvas>' : '<p class="small mute">Add weekly check-ins to see your trend.</p>'}</div>
  <div class="card"><h3>Weekly photos</h3>${ph.length ? `<div class="photos">${ph.slice().reverse().map(x => `<figure data-act="viewPhoto" data-id="${esc(x.id)}"><img src="${esc(x.img)}" loading="lazy" alt=""><figcaption>${fmtDate(x.date)}${x.kg ? ` · ${esc(x.kg)}kg` : ''}</figcaption></figure>`).join('')}</div>` : '<p class="small mute">No photos yet. Tap “Check-in” to add your first.</p>'}</div>
  <div class="card"><h3>Workout history</h3>${D.sessions.length ? D.sessions.slice().reverse().slice(0, 30).map(s => `<div class="hist row between"><div><b>${esc(s.title)}</b><div class="small mute">${fmtDate(s.date)} · ${fmtTime(s.duration)} · ${esc(s.reps)} reps</div></div>${s.form != null ? `<span class="pill" style="color:${s.form >= 80 ? 'var(--good)' : s.form >= 60 ? 'var(--warn)' : 'var(--bad)'}">Form ${esc(s.form)}%</span>` : ''}</div>`).join('') : '<p class="small mute">Complete your first workout to see it here.</p>'}</div>`;
}
function drawWeightChart() {
  const c = $('#wChart'); if (!c) return; const w = D.weights.slice(-20);
  const dpr = window.devicePixelRatio || 1, W2 = c.clientWidth, H = c.clientHeight; c.width = W2 * dpr; c.height = H * dpr;
  const x = c.getContext('2d'); x.scale(dpr, dpr);
  const vals = w.map(v => v.kg); let mn = Math.min(...vals), mx = Math.max(...vals); if (mx - mn < 2) { mn -= 1; mx += 1; }
  const pad = 28, px = i => pad + i * (W2 - pad * 1.5) / Math.max(1, w.length - 1), py = v => 12 + (H - 40) * (1 - (v - mn) / (mx - mn));
  x.strokeStyle = '#262d36'; x.fillStyle = '#8b96a3'; x.font = '11px system-ui'; x.lineWidth = 1;
  [mn, (mn + mx) / 2, mx].forEach(v => { x.beginPath(); x.moveTo(pad, py(v)); x.lineTo(W2, py(v)); x.stroke(); x.fillText(v.toFixed(1), 0, py(v) + 4); });
  x.strokeStyle = '#c6f432'; x.lineWidth = 2.5; x.beginPath(); w.forEach((v, i) => i ? x.lineTo(px(i), py(v.kg)) : x.moveTo(px(i), py(v.kg))); x.stroke();
  x.fillStyle = '#c6f432'; w.forEach((v, i) => { x.beginPath(); x.arc(px(i), py(v.kg), 3.5, 0, 7); x.fill(); });
  x.fillStyle = '#8b96a3'; x.fillText(fmtDate(w[0].date), pad, H - 6); const l = fmtDate(w[w.length - 1].date); x.fillText(l, W2 - x.measureText(l).width, H - 6);
}

function viewProfile() {
  const p = D.profile, n = nutrition(p), b = bmi(p);
  const bc = b < 18.5 ? 'Underweight' : b < 25 ? 'Healthy' : b < 30 ? 'Overweight' : 'Obese';
  const used = (LS.bytes() / 1024 / 1024).toFixed(1);
  return `<div class="card center stack"><label style="cursor:pointer">${avatar(p, 'lg').replace('avatar lg', 'avatar lg" style="margin:0 auto')}<input type="file" accept="image/*" data-photo="avatar" hidden></label>
    <div><h2 style="margin:0">${esc(p.name)}</h2><div class="small mute">${GOALS[p.goal].ic} ${GOALS[p.goal].t} · ${PLACES[p.place].ic} ${PLACES[p.place].t}</div></div></div>
  <div class="grid3"><div class="stat"><b>${p.weight}</b><span>kg</span></div><div class="stat"><b>${p.height}</b><span>cm</span></div><div class="stat"><b>${b.toFixed(1)}</b><span>BMI · ${bc}</span></div></div>
  <div class="card small stack"><div class="row between"><span class="mute">Level</span><b>${LEVELS[p.level].t}</b></div><div class="row between"><span class="mute">Schedule</span><b>${p.days} days × ${p.minutes} min</b></div>
    <div class="row between"><span class="mute">Equipment</span><b style="text-align:right">${p.place === 'gym' ? 'Full gym' : p.equipment.map(e => EQUIP[e].t).join(', ')}</b></div>
    <div class="row between"><span class="mute">Limitations</span><b>${p.injuries.map(i => INJ[i].t).join(', ')}</b></div>
    <div class="row between"><span class="mute">Diet</span><b>${DIETS[p.diet].t} · ${CUISINE[p.cuisine].t} · ${p.meals} meals</b></div>
    <div class="row between"><span class="mute">Daily target</span><b>${n.kcal} kcal · ${n.protein} g protein</b></div>
    <button class="btn ghost block" data-act="editProfile">✏️ Edit answers & rebuild plan</button></div>
  <div class="card stack"><h3>Settings</h3>
    <div class="row between"><span>🔊 Voice coach (counts reps & form cues)</span><button class="btn sm ${D.settings.voice ? '' : 'ghost'}" data-act="toggleVoice">${D.settings.voice ? 'On' : 'Off'}</button></div>
    <div class="row between"><span>👥 Switch / add person</span><button class="btn ghost sm" data-act="switchUser">Switch</button></div>
    <div class="row between"><span>💾 Backup data</span><div class="row"><button class="btn ghost sm" data-act="exportData">Export</button><label class="btn ghost sm">Import<input type="file" accept=".json,application/json" data-import hidden></label></div></div>
    ${LS.ok ? '' : '<p class="small" style="color:var(--warn)">⚠️ Browser storage is blocked (private mode?). Data will be lost when you close this tab — export a backup.</p>'}
    <p class="tiny mute">All data is stored only in this browser (≈${used} MB used of ~5 MB). Clearing browser data deletes it — export a backup regularly.</p>
    <button class="btn danger block" data-act="deleteProfile">Delete ${esc(p.name)}’s data</button></div>
  <div class="card small mute stack"><b style="color:var(--text)">📷 Camera tips for best tracking</b><p>• Place phone 2–3 m away at waist height, full body in frame.<br>• Side view for squats, push-ups, lunges, hinges, planks. Front view for curls, presses, raises, jacks.<br>• Good light in front of you, plain background, fitted clothes.<br>• Pose AI runs 100% on your device — video is never uploaded.</p></div>`;
}

// ================= check-in & photos =================
function checkinSheet() {
  const last = D.weights[D.weights.length - 1];
  sheet(`<h2>Weekly check-in 📸</h2><p class="small mute">Week ${weekNo()} · Use the same spot, light & pose (front, relaxed) every week.</p>
  <label class="photo-drop" id="ciDrop"><div id="ciPrev" style="font-size:36px">📷</div><div class="small mute">Tap to take / choose photo</div><input type="file" accept="image/*" data-photo="checkin" hidden></label>
  <div class="grid2"><div><label class="f">Weight (kg)</label><input type="number" inputmode="decimal" id="ciKg" value="${last ? last.kg : D.profile.weight}"></div><div><label class="f">Waist (cm, optional)</label><input type="number" inputmode="decimal" id="ciWaist"></div></div>
  <div><label class="f">How do you feel? (optional)</label><input type="text" id="ciNote" maxlength="80" placeholder="Energy, sleep, soreness…"></div>
  <button class="btn block" data-act="saveCheckin">Save check-in</button>`);
}
let ciImg = '';
async function saveCheckin() {
  const kg = parseFloat($('#ciKg')?.value); if (!(kg >= 25 && kg <= 300)) return toast('Enter your weight (25–300 kg)');
  const waist = sNum(parseFloat($('#ciWaist').value), 30, 250, null), note = sStr($('#ciNote').value.trim(), 80);
  if (ciImg) D.photos.push({ id: uid(), date: dkey(), img: ciImg, kg, waist, note });
  const wi = D.weights.findIndex(w => w.date === dkey()); wi >= 0 ? D.weights[wi].kg = kg : D.weights.push({ date: dkey(), kg, waist });
  D.profile.weight = kg;
  if (!Store.save()) { if (ciImg) D.photos.pop(); toast('Storage full: export a backup and delete some old photos'); return; }
  ciImg = ''; closeSheet(); render(); toast('✅ Check-in saved. Targets updated for your new weight.');
}
function viewPhoto(id) {
  const x = D.photos.find(p => p.id === id); if (!x) return;
  sheet(`<img src="${esc(x.img)}" alt="" style="border-radius:14px;margin:0 auto;max-height:65vh">
    <div class="row between"><div><b>${fmtDate(x.date)}</b><div class="small mute">${x.kg ? esc(x.kg) + ' kg' : ''}${x.waist ? ' · waist ' + esc(x.waist) + ' cm' : ''}${x.note ? ' · ' + esc(x.note) : ''}</div></div><button class="btn danger sm" data-act="delPhoto" data-id="${esc(x.id)}">Delete</button></div>`);
}

// ================= workout session =================
let S = null, tickT = null;
function exInfo(id) {
  const ex = exById(id); if (!ex) return;
  sheet(`<div class="row between"><h2 style="margin:0">${ex.name}</h2>${ex.track ? '<span class="pill cam">📷 AI tracked</span>' : '<span class="pill">⏱ Manual</span>'}</div>
  <p>${ex.how}</p><ul class="cues">${ex.cues.map(c => `<li>${c}</li>`).join('')}</ul>
  <p class="small mute">${ex.track ? `Camera: <b>${ex.view === 'side' ? 'side view' : 'front view'}</b>, full body visible.` : 'Count reps yourself and tap + after each one, or use the timer.'}</p>
  <button class="btn ghost block" data-act="closeSheet">Got it</button>`);
}
function freePractice() {
  const list = EXERCISES.filter(e => e.track && e.req.every(q => equipSet(D.profile).has(q)));
  sheet(`<h2>Free practice 📷</h2><p class="small mute">Pick any move — the camera counts reps and checks form.</p>
  ${list.map(e => `<div class="ex" data-act="startFree" data-id="${e.id}"><div class="grow"><b>${e.name}</b><div class="meta">${e.view} view</div></div><span class="pill cam">Start</span></div>`).join('')}`);
}
function buildSession(items, title, dayIdx) {
  return { title, dayIdx, items: items.map(it => { const ex = exById(it.id), b = D.prog[it.id] || 0;
      return { ex, sets: it.sets, rest: it.rest, target: ex.unit === 'time' ? it.secs + b * 5 : it.reps + b, results: [] }; }),
    i: 0, set: 0, phase: 'overview', start: 0, wu: 0, wuT: 0, camOn: false, camWanted: false };
}
function openSession(sess) {
  S = sess; closeSheet(); nav(false);
  layer.innerHTML = `<div class="session" id="sess">
    <div class="sess-top"><button class="btn ghost sm" data-act="sessQuit">✕</button><div class="grow"><b id="sTitle"></b><div class="tiny mute" id="sSub"></div></div><span class="pill" id="sClock">00:00</span></div>
    <div class="wrap stack">
      <div id="camWrap" style="display:none">
        <div class="cam" id="camBox"><video id="camVideo" playsinline muted autoplay></video><canvas id="camCanvas"></canvas>
          <div class="hud"><div class="reps" id="hudReps">0</div><div class="ang" id="hudAng"></div></div>
          <div class="depth"><i id="hudDepth"></i></div><div class="fb info" id="hudFb">Get into position</div>
          <div class="ov" id="camOv"><div class="stack"><div style="font-size:42px">📷</div><p id="camOvTxt">AI camera counts your reps & checks posture.<br><span class="tiny">Runs on your device. Nothing is uploaded.</span></p><button class="btn" data-act="camStart">Start AI camera</button></div></div>
        </div>
        <div class="row between" style="margin-top:8px"><span class="tiny mute" id="camTip"></span><div class="row"><button class="btn ghost sm" data-act="camFlip">🔄</button><button class="btn ghost sm" data-act="camStop">Stop cam</button></div></div>
      </div>
      <div id="sessPanel"></div>
    </div></div>`;
  document.body.style.overflow = 'hidden';
  try { history.pushState({ fc: 'session' }, ''); } catch (e) { }
  requestWake();
  clearInterval(tickT); tickT = setInterval(() => { try { tick(); } catch (e) { console.error(e); } }, 250);
  renderPanel();
}
function curItem() { return S.items[S.i]; }
function setDots(it) { return `<div class="setdots">${Array.from({ length: it.sets }, (_, k) => `<i class="${k < S.set ? 'on' : k === S.set ? 'cur' : ''}"></i>`).join('')}</div>`; }
function ring(frac, inner, color = 'var(--acc)') {
  const R = 96, C = 2 * Math.PI * R;
  return `<div class="ring"><svg width="220" height="220"><circle cx="110" cy="110" r="${R}" stroke="#262d36" stroke-width="12" fill="none"/><circle id="ringArc" cx="110" cy="110" r="${R}" stroke="${color}" stroke-width="12" fill="none" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - frac)}"/></svg><div class="c">${inner}</div></div>`;
}
function setRing(frac) { const a = $('#ringArc'); if (a) { const C = 2 * Math.PI * 96; a.setAttribute('stroke-dashoffset', C * (1 - clamp(frac, 0, 1))); } }
function showCam(show) { const w = $('#camWrap'); if (w) w.style.display = show ? '' : 'none'; }

function renderPanel() {
  const P = $('#sessPanel'); if (!P) return; const it = curItem();
  const totalMin = Math.round((S.items.reduce((t, x) => t + exSeconds(x.ex, { sets: x.sets, rest: x.rest, reps: x.target, secs: x.target }), 0) + 480) / 60);
  $('#sTitle').textContent = S.title;
  if (S.phase === 'overview') {
    $('#sSub').textContent = `${S.items.length} exercises · ~${totalMin} min`; showCam(false);
    P.innerHTML = `<div class="card hero stack"><h2 style="margin:0">Ready, ${esc(D.profile.name)}? 🔥</h2><p class="mute small">5 min warm-up → ${S.items.length} exercises → 3 min cool-down. Camera exercises count reps automatically.</p></div>
      <div class="card">${S.items.map((x, k) => `<div class="ex"><div class="num">${k + 1}</div><div class="grow"><b>${x.ex.name}</b><div class="meta">${x.sets} × ${x.ex.unit === 'time' ? x.target + 's' : x.target + ' reps'} · rest ${x.rest}s · set ≈ ${x.ex.unit === 'time' ? x.target : x.target * (x.ex.tempo || 3)}s</div></div>${x.ex.track ? '<span class="pill cam">📷</span>' : ''}</div>`).join('')}</div>
      <div class="card small mute">📱 Prop your phone 2–3 m away, full body in view. Turn volume up for voice counting.</div>
      <div class="row"><button class="btn ghost grow" data-act="skipWarmup">Skip warm-up</button><button class="btn grow" data-act="beginWarmup">▶ Start warm-up</button></div>`;
    return;
  }
  if (S.phase === 'warmup' || S.phase === 'cooldown') {
    const list = S.phase === 'warmup' ? WARMUP : COOLDOWN, cur = list[S.wu];
    $('#sSub').textContent = `${S.phase === 'warmup' ? 'Warm-up' : 'Cool-down'} · ${S.wu + 1}/${list.length}`; showCam(false);
    P.innerHTML = `<div class="center stack"><span class="pill acc">${S.phase === 'warmup' ? 'WARM-UP' : 'COOL-DOWN'}</span><h2>${cur.name}</h2>
      ${ring(1, `<div><div class="big-timer" id="wuT">${cur.secs}</div><div class="small mute">seconds</div></div>`, 'var(--info)')}
      <p class="small mute">Next: ${list[S.wu + 1]?.name || (S.phase === 'warmup' ? S.items[0].ex.name : 'Finish 🎉')}</p>
      <div class="row"><button class="btn ghost grow" data-act="wuSkipAll">Skip all</button><button class="btn grow" data-act="wuNext">Next ›</button></div></div>`;
    return;
  }
  if (S.phase === 'rest') {
    const nx = S.next; const nIt = S.items[nx.i];
    $('#sSub').textContent = 'Rest'; showCam(false);
    P.innerHTML = `<div class="center stack"><span class="pill">REST · breathe</span>
      ${ring(1, `<div><div class="big-timer" id="restT">${S.restLeft}</div><div class="small mute">seconds</div></div>`, 'var(--acc2)')}
      <div class="card"><div class="small mute">Up next</div><b style="font-size:18px">${nIt.ex.name}</b><div class="small mute">Set ${nx.set + 1} of ${nIt.sets} · ${nIt.ex.unit === 'time' ? nIt.target + 's' : nIt.target + ' reps'}</div></div>
      ${S.lastSet ? `<p class="small">Last set: <b>${S.lastSet}</b></p>` : ''}
      <div class="row"><button class="btn ghost grow" data-act="restAdd">+15s</button><button class="btn grow" data-act="restSkip">Skip rest ›</button></div></div>`;
    return;
  }
  if (S.phase === 'work') {
    const ex = it.ex, time = ex.unit === 'time', setSecs = time ? it.target : it.target * (ex.tempo || 3);
    $('#sSub').textContent = `Exercise ${S.i + 1}/${S.items.length} · Set ${S.set + 1}/${it.sets}`;
    showCam(!!ex.track);
    if (ex.track) { $('#camTip').textContent = `Best: ${ex.view} view, full body visible`; $('#hudReps').innerHTML = time ? '0<small>s</small>' : `0<small>/${it.target}</small>`; }
    P.innerHTML = `<div class="row between"><div><h2 style="margin:0">${ex.name}</h2><div class="small mute">Target: <b class="acc">${time ? it.target + ' sec' : it.target + ' reps'}</b> · set time ≈ ${setSecs}s · rest ${it.rest}s</div></div></div>
      <div class="row between">${setDots(it)}<span class="tiny mute">Set ${S.set + 1} of ${it.sets}</span></div>
      ${time ? `${ring(0, `<div><div class="big-timer" id="holdT">${it.target}</div><div class="small mute" id="holdLbl">${ex.track ? 'hold with good form' : 'tap start'}</div></div>`)}
        <button class="btn ghost block" data-act="holdToggle" id="holdBtn">${ex.track ? '▶ Start timer (no camera)' : '▶ Start timer'}</button>`
      : `<div class="card center"><div class="small mute">Reps ${ex.track ? '(camera counts · tap to adjust)' : '(tap + after each rep)'}</div>
        <div class="counter"><button data-act="repMinus">−</button><b id="repN">${S.count}</b><button data-act="repPlus">＋</button></div>
        <div class="small mute">Set timer <b id="setT">00:00</b> / target ≈ ${fmtTime(setSecs)}</div></div>`}
      ${ex.weighted ? `<div class="row"><label class="f grow" style="margin:0">Weight used (kg, optional)</label><input type="number" inputmode="decimal" id="wKg" style="width:110px" value="${S.lastKg?.[ex.id] ?? ''}"></div>` : ''}
      <button class="btn block" data-act="finishSet">✓ Finish set</button>
      <details class="card"><summary><b>How to do it</b></summary><p style="margin-top:8px">${ex.how}</p><ul class="cues" style="margin-top:6px">${ex.cues.map(c => `<li>${c}</li>`).join('')}</ul></details>
      <div class="row"><button class="btn ghost sm grow" data-act="skipEx">Skip exercise</button></div>`;
    return;
  }
  if (S.phase === 'done') {
    showCam(false); stopCam(); $('#sSub').textContent = 'Workout complete';
    const sum = summary();
    P.innerHTML = `<div class="center stack"><div style="font-size:56px">🏆</div><h1>Great work, ${esc(D.profile.name)}!</h1><p class="mute">Workout saved.</p></div>
      <div class="grid3"><div class="stat"><b>${fmtTime(sum.duration)}</b><span>duration</span></div><div class="stat"><b>${sum.reps}</b><span>reps</span></div><div class="stat"><b>${sum.form ?? '–'}${sum.form != null ? '%' : ''}</b><span>form score</span></div></div>
      <div class="card">${S.items.map(x => `<div class="hist row between"><div><b>${x.ex.name}</b><div class="small mute">${x.results.map(r => x.ex.unit === 'time' ? r.reps + 's' : r.reps + ' reps' + (r.kg ? ' @' + r.kg + 'kg' : '')).join(' · ') || 'skipped'}</div></div>${S.levelUps?.includes(x.ex.id) ? '<span class="pill acc">⬆ +1 next time</span>' : ''}</div>`).join('')}</div>
      ${S.heavier?.length ? `<div class="card small">💪 You maxed out reps on <b>${S.heavier.map(id => exById(id).name).join(', ')}</b>. Use a slightly heavier weight or harder variation next time (reps reset).</div>` : ''}
      <button class="btn block" data-act="sessClose">Done</button>`;
  }
}
function summary() {
  let reps = 0, good = 0, tracked = 0;
  S.items.forEach(x => x.results.forEach(r => { if (x.ex.unit !== 'time') reps += r.reps; if (r.tracked) { tracked += r.reps; good += r.good; } }));
  return { duration: Math.round((Date.now() - S.start) / 1000), reps, form: tracked ? Math.round(good / tracked * 100) : null };
}
function beginWork() {
  if (!S) return;
  S.setToken = (S.setToken || 0) + 1;
  S.phase = 'work'; S.count = 0; S.adj = 0; S.setStart = Date.now(); S.hold = 0; S.holdRun = false; S.fbHold = 0; S.autoDone = false;
  const it = curItem(); S.tracker = it.ex.track ? makeTracker(it.ex.track) : null;
  renderPanel();
  if (it.ex.track && S.camWanted && !S.camOn) camStart();
  if (!it.ex.track && S.camOn) stopCam();
  speak(`${it.ex.name}. Set ${S.set + 1}. ${it.ex.unit === 'time' ? it.target + ' seconds' : it.target + ' reps'}.`, true);
}
function finishSet(token) {
  if (!S || S.phase !== 'work') return;
  if (token != null && token !== S.setToken) return; // stale auto-finish from an earlier set
  const it = curItem(), ex = it.ex;
  const kg = parseFloat($('#wKg')?.value) || null; if (kg) { S.lastKg = S.lastKg || {}; S.lastKg[ex.id] = kg; }
  const camTracked = !!(S.tracker && S.camOn);
  const reps = ex.unit === 'time' ? Math.round(S.hold) : S.count;
  const good = camTracked && ex.unit !== 'time' ? Math.min(reps, (S.tracker.good || 0) + Math.max(0, S.adj)) : reps;
  it.results.push({ reps, good, tracked: camTracked && ex.unit !== 'time', secs: Math.round((Date.now() - S.setStart) / 1000), kg });
  S.lastSet = ex.unit === 'time' ? `${reps}s held` : `${reps} reps${camTracked ? ` · ${reps ? Math.round(good / reps * 100) : 0}% good form` : ''}`;
  beep(660, .15); vibrate(80);
  advance();
}
function advance(skipEx) {
  if (!S) return; const it = curItem();
  let ni = S.i, ns = S.set + 1;
  if (skipEx || ns >= it.sets) { ni = S.i + 1; ns = 0; }
  if (ni >= S.items.length) { return startCooldown(); }
  S.next = { i: ni, set: ns }; S.phase = 'rest'; S.restTotal = skipEx ? 10 : it.rest; S.restLeft = S.restTotal; S.restEnd = Date.now() + S.restTotal * 1000;
  renderPanel(); speak(`Rest ${S.restLeft} seconds`, true);
}
function endRest() { if (!S || S.phase !== 'rest') return; S.i = S.next.i; S.set = S.next.set; beep(990, .2); vibrate([60, 60, 60]); beginWork(); }
function startCooldown() { S.phase = 'cooldown'; S.wu = 0; S.wuEnd = Date.now() + COOLDOWN[0].secs * 1000; stopCam(); renderPanel(); speak('Great job! Let’s cool down.', true); }
function finishSession() {
  if (!S || S.phase === 'done') return;
  S.phase = 'done';
  const sum = summary(); S.levelUps = []; S.heavier = [];
  S.items.forEach(x => {
    if (!x.results.length) return;
    const full = x.results.length >= x.sets && x.results.every(r => r.reps >= x.target) && (!x.results[0].tracked || x.results.every(r => r.good >= r.reps * 0.7));
    if (full && S.dayIdx != null) { const b = (D.prog[x.ex.id] || 0) + 1; if (b > 4 && x.ex.weighted) { D.prog[x.ex.id] = 0; S.heavier.push(x.ex.id); } else { D.prog[x.ex.id] = Math.min(b, 6); S.levelUps.push(x.ex.id); } }
  });
  D.sessions.push({ id: uid(), date: dkey(), title: S.title, duration: sum.duration, reps: sum.reps, form: sum.form,
    items: S.items.map(x => ({ id: x.ex.id, sets: x.results })) });
  Store.save(); renderPanel(); speak('Workout complete. Awesome work!', true);
}
function closeSession() {
  stopCam(); clearInterval(tickT); S = null; layer.innerHTML = ''; document.body.style.overflow = ''; try { speechSynthesis.cancel(); } catch (e) { }
  releaseWake(); if (history.state && history.state.fc === 'session') history.back();
  render();
}
// keep screen awake during workouts
let wakeLock = null;
async function requestWake() { try { if ('wakeLock' in navigator && !wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); } } catch (e) { wakeLock = null; } }
function releaseWake() { try { wakeLock && wakeLock.release(); } catch (e) { } wakeLock = null; }
function tick() {
  if (!S) return; const now = Date.now();
  if (S.start) $('#sClock').textContent = fmtTime((now - S.start) / 1000);
  if (S.phase === 'warmup' || S.phase === 'cooldown') {
    const list = S.phase === 'warmup' ? WARMUP : COOLDOWN, left = Math.ceil((S.wuEnd - now) / 1000);
    const el = $('#wuT'); if (el) el.textContent = Math.max(0, left); setRing(left / list[S.wu].secs);
    if (left <= 3 && left > 0 && left !== S.lastBeep) { S.lastBeep = left; beep(520, .08); }
    if (left <= 0) wuNext();
  } else if (S.phase === 'rest') {
    const left = Math.ceil((S.restEnd - now) / 1000); S.restLeft = left;
    const el = $('#restT'); if (el) el.textContent = Math.max(0, left); setRing(left / Math.max(1, S.restTotal));
    if (left <= 3 && left > 0 && left !== S.lastBeep) { S.lastBeep = left; beep(520, .08); speakCount(left); }
    if (left <= 0) endRest();
  } else if (S.phase === 'work') {
    const it = curItem();
    const st = $('#setT'); if (st) st.textContent = fmtTime((now - S.setStart) / 1000);
    if (it.ex.unit === 'time') {
      const dt = (now - (S.lastTick || now)) / 1000;
      if (S.holdRun && !(S.tracker && S.camOn)) S.hold += dt;
      const left = Math.max(0, it.target - S.hold); const el = $('#holdT'); if (el) el.textContent = Math.ceil(left);
      setRing(S.hold / it.target);
      if (S.tracker && S.camOn) $('#hudReps').innerHTML = `${Math.floor(S.hold)}<small>s</small>`;
      if (left <= 0 && !S.autoDone) { S.autoDone = true; speak('Time! Great hold.', true); const tk = S.setToken; setTimeout(() => finishSet(tk), 600); }
    }
  }
  S.lastTick = now;
}
function wuNext() {
  if (!S || (S.phase !== 'warmup' && S.phase !== 'cooldown')) return;
  const list = S.phase === 'warmup' ? WARMUP : COOLDOWN; S.wu++;
  if (S.wu >= list.length) { if (S.phase === 'warmup') { S.i = 0; S.set = 0; beginWork(); } else finishSession(); return; }
  S.wuEnd = Date.now() + list[S.wu].secs * 1000; renderPanel(); speak(list[S.wu].name, true);
}
// --- camera handling ---
async function camStart() {
  if (!S || S.camStarting) return;
  const ov = $('#camOv'), txt = $('#camOvTxt'); if (!ov || !txt) return;
  S.camWanted = true; S.camStarting = true; const sess = S;
  ov.style.display = ''; ov.querySelector('button').style.display = 'none';
  try {
    await PoseCam.start($('#camVideo'), $('#camCanvas'), onPose, m => { if (m && txt.isConnected) txt.textContent = m; });
    sess.camStarting = false;
    if (S !== sess || !$('#camVideo')) { PoseCam.stop(); return; } // session closed while loading
    S.camOn = true; ov.style.display = 'none';
  } catch (e) {
    sess.camStarting = false;
    if (e && e.message === 'cancelled') return;
    if (S !== sess || !ov.isConnected) return;
    console.error(e); S.camOn = false; S.camWanted = false; ov.querySelector('button').style.display = '';
    txt.innerHTML = `⚠️ ${esc(camErrorText(e))}<br><span class="tiny">You can still count reps manually below.</span>`;
  }
}
function camErrorText(e) {
  const n = e && e.name;
  if (n === 'NotAllowedError' || n === 'SecurityError') return 'Camera permission denied. Allow camera for this site in browser settings, then try again.';
  if (n === 'NotFoundError' || n === 'OverconstrainedError') return 'No camera found on this device.';
  if (n === 'NotReadableError' || n === 'AbortError') return 'Camera is busy — close other apps using the camera and retry.';
  if (!window.isSecureContext) return 'Camera needs a secure (https) link. Open the GitHub Pages URL.';
  const m = String((e && e.message) || '');
  if (m && m.length < 140 && !/third_party|StartGraph|zip|wasm/i.test(m)) return m;
  return 'Could not start the AI coach. Check your internet (needed the first time), then reload and try again.';
}
function stopCam() { PoseCam.stop(); if (S) S.camOn = false; const ov = $('#camOv'); if (ov) { ov.style.display = ''; ov.querySelector('button').style.display = ''; $('#camOvTxt').innerHTML = 'Camera paused. Tap to start again.'; } }
let lastPoseT = 0;
function onPose(lm) {
  if (!S || S.phase !== 'work' || !S.tracker) { PoseCam.color = '#c6f432'; return; }
  const it = curItem(), now = Date.now(), fb = $('#hudFb'); if (!fb) return;
  const setFb = (msg, lvl) => { fb.textContent = msg; fb.className = 'fb ' + lvl; };
  if (!lm) { setFb('Step into the frame — I can’t see you', 'info'); lastPoseT = now; return; }
  let r; try { r = S.tracker.update(lm); } catch (e) { console.warn(e); return; }
  if (!r.visible) { setFb(`Move back — I need your full body in view (${it.ex.view} view)`, 'info'); PoseCam.color = '#56b6ff'; lastPoseT = now; return; }
  $('#hudAng').textContent = r.angle != null ? `${r.label} ${r.angle}°` : '';
  $('#hudDepth').style.height = Math.round((r.progress || 0) * 100) + '%';
  if (it.ex.unit === 'time') {
    if (r.holding) S.hold += (now - (lastPoseT || now)) / 1000;
    const hl = $('#holdLbl'); if (hl) hl.textContent = r.holding ? 'holding ✓' : 'paused — fix form';
  } else {
    if (r.events.includes('rep') || r.events.includes('rep_bad')) {
      S.count = Math.max(0, S.tracker.reps + S.adj); $('#repN').textContent = S.count;
      $('#hudReps').innerHTML = `${S.count}<small>/${it.target}</small>`;
      beep(r.events.includes('rep') ? 880 : 400, .1); speakCount(S.count);
      if (S.count >= it.target && !S.autoDone) { S.autoDone = true; const tk = S.setToken; setTimeout(() => { if (S && S.setToken === tk) { speak('Set complete!', true); finishSet(tk); } }, 900); }
    }
  }
  lastPoseT = now;
  if (r.level === 'bad' || r.level === 'warn') { S.fbHold = now + 1600; S.fbMsg = r.msg; S.fbLvl = r.level; if (r.level === 'bad') speak(r.msg); }
  if (now < S.fbHold) setFb(S.fbMsg, S.fbLvl); else setFb(r.msg, r.level);
  PoseCam.color = now < S.fbHold && S.fbLvl === 'bad' ? '#ff5468' : '#c6f432';
}

// ================= actions =================
const ACT = {
  wizBack() { if (W._step === 0) { if (W._edit || Store.profiles().length) { W = null; if (!D?.profile) D = null; render(); } return; } W._step--; renderWizard(); },
  wizNext() { const st = wizSteps()[W._step]; const err = st.v && st.v(); if (err) return toast(err); if (W._step === wizSteps().length - 1) return finishWizard(); W._step++; renderWizard(); },
  pickProfile(el) { D = Store.load(el.dataset.id); if (!D) return toast('Could not load this profile (data damaged). You can delete & recreate it.'); Store.setActive(D.id); TAB = 'home'; render(); },
  newProfile() { D = newData(); startWizard(); },
  switchUser() { D = null; Store.setActive(null); render(); },
  startDay(el) { const d = +el.dataset.day, day = D.plan.week[d]; if (!day || day.type !== 'train' || !day.items.length || S) return; openSession(buildSession(day.items, day.title, d)); },
  goDay(el) { SEL_DAY = +el.dataset.day; TAB = 'workout'; render(); },
  selDay(el) { SEL_DAY = +el.dataset.day; render(); },
  dietDay(el) { DIET_DAY = +el.dataset.day; render(); },
  regenDiet() { D.dietSeed = (D.dietSeed || 1) + 1; Store.save(); render(); toast('🔀 New meal ideas'); },
  async regenPlan() { if (!await ask('Shuffle exercises for a fresh plan? (Same schedule & goal)', 'Shuffle')) return; D.plan = generatePlan(D.profile); Store.save(); render(); toast('🔀 New plan created'); },
  editProfile() { startWizard(D.profile); },
  exInfo(el) { exInfo(el.dataset.id); },
  closeSheet() { closeSheet(); },
  reload() { location.reload(); },
  resetPlan() { if (D?.profile) { D.plan = generatePlan(D.profile); Store.save(); } TAB = 'home'; render(); },
  freePractice() { freePractice(); },
  startFree(el) { const ex = exById(el.dataset.id); if (!ex || S) return; const it = prescribe(ex, D.profile); const s = buildSession([it], 'Practice: ' + ex.name, null); s.camWanted = true; openSession(s); S.start = Date.now(); S.i = 0; S.set = 0; beginWork(); },
  checkin() { ciImg = ''; checkinSheet(); },
  saveCheckin() { saveCheckin(); },
  viewPhoto(el) { viewPhoto(el.dataset.id); },
  async delPhoto(el) { if (!await ask('Delete this photo?', 'Delete')) return; D.photos = D.photos.filter(p => p.id !== el.dataset.id); Store.save(); closeSheet(); render(); },
  toggleVoice() { D.settings.voice = !D.settings.voice; Store.save(); render(); if (D.settings.voice) speak('Voice coach on', true); },
  exportData() { const b = new Blob([JSON.stringify(D)], { type: 'application/json' }); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `fitcoach-${D.profile.name.replace(/\W+/g, '_')}-${dkey()}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); },
  async deleteProfile() { if (!await ask(`Delete all of ${D.profile.name}’s data on this device? This can’t be undone.`, 'Delete')) return; Store.remove(D.id); D = null; render(); },
  // session
  beginWarmup() { S.start = Date.now(); S.phase = 'warmup'; S.wu = 0; S.wuEnd = Date.now() + WARMUP[0].secs * 1000; renderPanel(); speak('Warm up. ' + WARMUP[0].name, true); },
  skipWarmup() { S.start = Date.now(); S.i = 0; S.set = 0; beginWork(); },
  wuNext() { wuNext(); },
  wuSkipAll() { S.wu = 999; wuNext(); },
  restAdd() { if (S?.phase === 'rest') { S.restEnd += 15000; S.restTotal += 15; } },
  restSkip() { endRest(); },
  repPlus() { if (S?.phase !== 'work') return; S.adj++; S.count = Math.max(0, (S.tracker?.reps || 0) + S.adj); $('#repN').textContent = S.count; const h = $('#hudReps'); if (h) h.innerHTML = `${S.count}<small>/${curItem().target}</small>`; beep(880, .06); },
  repMinus() { if (S?.phase !== 'work' || S.count <= 0) return; S.adj--; S.count = Math.max(0, (S.tracker?.reps || 0) + S.adj); $('#repN').textContent = S.count; const h = $('#hudReps'); if (h) h.innerHTML = `${S.count}<small>/${curItem().target}</small>`; },
  holdToggle() { if (S?.phase !== 'work') return; S.holdRun = !S.holdRun; $('#holdBtn').textContent = S.holdRun ? '⏸ Pause' : '▶ Resume'; $('#holdLbl').textContent = S.holdRun ? 'hold it!' : 'paused'; },
  finishSet() { finishSet(); },
  skipEx() { if (S?.phase === 'work') advance(true); },
  camStart() { camStart(); },
  camStop() { if (!S) return; S.camWanted = false; stopCam(); },
  async camFlip() { if (!S?.camOn) { PoseCam.facing = PoseCam.facing === 'user' ? 'environment' : 'user'; return toast(PoseCam.facing === 'user' ? 'Front camera selected' : 'Back camera selected'); }
    try { await PoseCam.flip(); } catch (e) { toast('Could not switch camera'); PoseCam.facing = PoseCam.facing === 'user' ? 'environment' : 'user'; } },
  async sessQuit() {
    if (!S || S.quitting) return;
    if (S.phase === 'done' || S.phase === 'overview') return closeSession();
    const any = S.items.some(x => x.results.length);
    S.quitting = true; const yes = await ask(any ? 'End workout now? Completed sets will be saved.' : 'Quit this workout?', 'End workout', 'Keep going'); if (S) S.quitting = false;
    if (!yes || !S) return;
    if (any) { finishSession(); } else closeSession();
  },
  sessClose() { closeSession(); },
};

document.addEventListener('click', e => {
  const t = e.target.closest('[data-tab]'); if (t) { TAB = t.dataset.tab; closeSheet(); render(); window.scrollTo(0, 0); return; }
  const s = e.target.closest('[data-set]');
  if (s && W && ['gender', 'goal', 'place', 'level', 'days', 'minutes', 'diet', 'cuisine', 'meals'].includes(s.dataset.set)) { W[s.dataset.set] = s.hasAttribute('data-num') ? +s.dataset.val : s.dataset.val; if (s.dataset.set === 'place' && (s.dataset.val === 'gym' || (W.equipment || []).includes('gym'))) W.equipment = []; renderWizard(); return; }
  const g = e.target.closest('[data-toggle]');
  if (g && W && ['equipment', 'injuries', 'allergies'].includes(g.dataset.toggle)) { const k = g.dataset.toggle, v = g.dataset.val; let a = W[k] || [];
    if (a.includes(v)) a = a.filter(x => x !== v); else if (v === 'none') a = ['none']; else a = [...a.filter(x => x !== 'none'), v];
    W[k] = a; renderWizard(); return; }
  const a = e.target.closest('[data-act]');
  if (a && Object.prototype.hasOwnProperty.call(ACT, a.dataset.act)) {
    try { const r = ACT[a.dataset.act](a, e); if (r && r.catch) r.catch(reportAppError); } catch (err) { reportAppError(err); }
  }
});
document.addEventListener('input', e => { const b = e.target.dataset?.bind; if (b && W && ['name', 'age', 'height', 'weight', 'target'].includes(b)) W[b] = String(e.target.value).slice(0, 30); });
document.addEventListener('change', async e => {
  const el = e.target;
  if (el.dataset?.photo && el.files?.[0]) {
    const f = el.files[0]; el.value = '';
    if (!/^image\//.test(f.type || 'image/')) return toast('Please choose an image file');
    if (f.size > 30 * 1024 * 1024) return toast('Image too large (max 30 MB)');
    try {
      const img = await fileToDataURL(f, 520, 0.72), thumb = await fileToDataURL(f, 120, 0.7);
      if (!safeImg(img)) throw new Error('bad image');
      if (el.dataset.photo === 'wiz') { if (!W) return; W.photo = img; W.thumb = thumb; renderWizard(); }
      else if (el.dataset.photo === 'avatar') { if (!D?.profile) return; const o = [D.profile.photo, D.profile.thumb]; D.profile.photo = img; D.profile.thumb = thumb; if (!Store.save()) { [D.profile.photo, D.profile.thumb] = o; return; } render(); toast('Photo updated'); }
      else if (el.dataset.photo === 'checkin') { ciImg = img; const pv = $('#ciPrev'); if (pv) pv.innerHTML = `<img src="${esc(img)}" alt="" style="max-height:220px;margin:0 auto;border-radius:12px">`; }
    } catch (err) { toast('Could not read that image'); }
  }
  if (el.hasAttribute?.('data-import') && el.files?.[0]) {
    const f = el.files[0]; el.value = '';
    if (f.size > 15 * 1024 * 1024) return toast('Backup file too large');
    try {
      const d = sanitizeData(parseJSON(await f.text()));
      if (!d || !d.profile || !d.plan) throw new Error('invalid');
      if (!await ask(`Import ${d.profile.name}’s data? It will replace any existing data for this person on this device.`, 'Import')) return;
      const prev = D; D = d;
      if (!Store.save()) { D = prev; return toast('Not enough storage to import this backup'); }
      Store.setActive(D.id); TAB = 'home'; render(); toast('✅ Data imported');
    } catch (err) { toast('Invalid or damaged backup file'); }
  }
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && S?.camOn) { S.camWanted = true; stopCam(); }
  if (!document.hidden && S) requestWake();
});
// Android back button: close sheets / confirm leaving a workout instead of exiting the app
window.addEventListener('popstate', () => {
  if ($('#sheet')) closeSheet();
  if (S) { try { history.pushState({ fc: 'session' }, ''); } catch (e) { } ACT.sessQuit(); }
});
// Global safety net: never leave the user on a blank screen
let lastErrToast = 0;
function reportAppError(err) {
  console.error(err);
  if (Date.now() - lastErrToast > 4000) { lastErrToast = Date.now(); toast('Something went wrong — your data is safe'); }
  if (!app.children.length && !S) renderCrash(err);
}
window.addEventListener('error', e => reportAppError(e.error || e.message));
window.addEventListener('unhandledrejection', e => { e.preventDefault(); reportAppError(e.reason); });
window.addEventListener('beforeunload', () => { try { PoseCam.stop(); } catch (e) { } });

// ================= boot =================
(function boot() {
  // anti-clickjacking: refuse to run inside someone else's frame
  try { if (window.top !== window.self) { document.body.innerHTML = '<p style="padding:30px;color:#fff;font-family:system-ui">For your safety, open FitCoach directly: <a style="color:#c6f432" target="_top" href="' + esc(location.href) + '">' + esc(location.href) + '</a></p>'; return; } }
  catch (e) { document.body.innerHTML = '<p style="padding:30px;color:#fff">Open this app directly in your browser.</p>'; return; }
  try {
    const id = Store.active(); if (id) D = Store.load(id);
    if (id && !D) Store.setActive(null);
    if (D) Store.save(); // re-save the cleaned/validated version
  } catch (e) { console.error(e); D = null; }
  render();
})();
