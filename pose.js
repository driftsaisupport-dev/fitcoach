/* FitCoach AI — on-device pose tracking (MediaPipe Pose Landmarker, free, runs in your browser) */

const MP_VER = '0.10.14';
// 1st choice: the copy bundled in this repo (lib/mediapipe) — no third-party code at runtime.
// Fallback: version-pinned public CDN.
const MP_SOURCES = [new URL('lib/mediapipe', document.baseURI).href.replace(/\/$/, ''), `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VER}`];
// Model: use lib/mediapipe/pose_landmarker_lite.task if you add it to the repo, else Google's official model host.
const MODEL_URLS = [new URL('lib/mediapipe/pose_landmarker_lite.task', document.baseURI).href,
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task'];
const MAX_MODEL_BYTES = 30 * 1024 * 1024;
async function fetchModel() {
  for (const u of MODEL_URLS) {
    try {
      const r = await fetch(u, { cache: 'force-cache', credentials: 'omit', referrerPolicy: 'no-referrer' });
      if (!r.ok) continue;
      const len = +r.headers.get('content-length') || 0; if (len > MAX_MODEL_BYTES) continue;
      const buf = new Uint8Array(await r.arrayBuffer());
      if (buf.length < 100000 || buf.length > MAX_MODEL_BYTES) continue; // not a real model file
      return buf;
    } catch (e) { }
  }
  throw new Error('Could not download the AI pose model. Check your internet connection (needed only the first time).');
}

const L = { nose: 0, lSh: 11, rSh: 12, lEl: 13, rEl: 14, lWr: 15, rWr: 16, lHip: 23, rHip: 24, lKn: 25, rKn: 26, lAn: 27, rAn: 28 };
const SIDE = {
  l: { sh: 11, el: 13, wr: 15, hip: 23, kn: 25, an: 27 },
  r: { sh: 12, el: 14, wr: 16, hip: 24, kn: 26, an: 28 },
};
const CONNECTIONS = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28], [27, 31], [28, 32], [27, 29], [28, 30]];

// ---------- geometry ----------
let ASPECT = 4 / 3; // width / height of the video, set every frame
const P = (lm, i) => ({ x: lm[i].x * ASPECT, y: lm[i].y, v: lm[i].visibility ?? 1 });
function angle(a, b, c) {
  const ab = Math.atan2(a.y - b.y, a.x - b.x), cb = Math.atan2(c.y - b.y, c.x - b.x);
  let d = Math.abs((ab - cb) * 180 / Math.PI);
  return d > 180 ? 360 - d : d;
}
function fromVertical(top, bottom) { // angle of segment vs vertical, degrees
  return Math.abs(Math.atan2(top.x - bottom.x, bottom.y - top.y) * 180 / Math.PI);
}
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
function visible(lm, ids, th = 0.5) { return ids.every(i => (lm[i].visibility ?? 1) > th); }
function sideVis(lm, s, keys) { return keys.reduce((t, k) => t + (lm[SIDE[s][k]].visibility ?? 1), 0); }
function bestSide(lm, keys) { return sideVis(lm, 'l', keys) >= sideVis(lm, 'r', keys) ? 'l' : 'r'; }

// ---------- tracker definitions ----------
// Angle-based rep trackers: joints [a,b,c] by side keys; start/target thresholds; dir 'dec' = target angle is smaller
const ANGLE_TRACKERS = {
  squat: { partial: 'Go deeper — thighs to parallel', j: ['hip', 'kn', 'an'], keys: ['sh', 'hip', 'kn', 'an'], start: 160, target: 100, dir: 'dec', label: 'Knee',
    check(lm, s, a, st) { const S = SIDE[s]; const lean = fromVertical(P(lm, S.sh), P(lm, S.hip));
      if (st.inRep && lean > 55) return 'Keep your chest up'; } },
  lunge: { partial: 'Go lower — back knee near floor', j: ['hip', 'kn', 'an'], keys: ['sh', 'hip', 'kn', 'an'], start: 155, target: 105, dir: 'dec', label: 'Knee', both: 'min',
    check(lm, s) { const S = SIDE[s]; if (fromVertical(P(lm, S.sh), P(lm, S.hip)) > 30) return 'Keep your torso upright'; } },
  pushup: { partial: 'Go lower — chest near floor', j: ['sh', 'el', 'wr'], keys: ['sh', 'el', 'wr', 'hip', 'an'], start: 150, target: 95, dir: 'dec', label: 'Elbow',
    check(lm, s) { return bodyLine(lm, s, 'an', 155); } },
  pushup_knee: { partial: 'Go lower — chest near floor', j: ['sh', 'el', 'wr'], keys: ['sh', 'el', 'wr', 'hip', 'kn'], start: 150, target: 95, dir: 'dec', label: 'Elbow',
    check(lm, s) { return bodyLine(lm, s, 'kn', 150); } },
  elbow_press: { partial: 'Full range — lower further', j: ['sh', 'el', 'wr'], keys: ['sh', 'el', 'wr'], start: 150, target: 95, dir: 'dec', label: 'Elbow' },
  curl: { partial: 'Curl all the way up', j: ['sh', 'el', 'wr'], keys: ['sh', 'el', 'wr', 'hip'], start: 145, target: 55, dir: 'dec', label: 'Elbow', both: 'avg',
    check(lm, s) { for (const k of ['l', 'r']) { const S = SIDE[k]; if (!visible(lm, [S.hip, S.sh, S.el])) continue;
      if (angle(P(lm, S.hip), P(lm, S.sh), P(lm, S.el)) > 35) return 'Keep elbows pinned to your sides'; } } },
  press: { partial: 'Press fully overhead', j: ['sh', 'el', 'wr'], keys: ['sh', 'el', 'wr'], start: 100, target: 155, dir: 'inc', label: 'Elbow', both: 'avg',
    check(lm, s, a, st) { return symmetry(lm, ['sh', 'el', 'wr'], 35, 'Press both arms evenly') ||
      (st.atTarget && wristBelowShoulder(lm) ? 'Press all the way overhead' : null); } },
  lateral: { partial: 'Raise to shoulder height', j: ['hip', 'sh', 'el'], keys: ['hip', 'sh', 'el'], start: 30, target: 75, dir: 'inc', label: 'Arm', both: 'avg',
    check(lm, s, a) { if (a > 110) return 'Stop at shoulder height'; return symmetry(lm, ['hip', 'sh', 'el'], 25, 'Raise both arms evenly'); } },
  hinge: { partial: 'Hinge deeper — hips back', j: ['sh', 'hip', 'kn'], keys: ['sh', 'hip', 'kn', 'an'], start: 160, target: 115, dir: 'dec', label: 'Hip',
    check(lm, s, a, st) { const S = SIDE[s]; const k = angle(P(lm, S.hip), P(lm, S.kn), P(lm, S.an));
      if (st.inRep && k < 115) return 'Push hips back — less knee bend'; } },
  bridge: { partial: 'Lift hips higher — squeeze glutes', j: ['sh', 'hip', 'kn'], keys: ['sh', 'hip', 'kn'], start: 140, target: 162, dir: 'inc', label: 'Hip' },
  row: { partial: 'Pull all the way to your hip', j: ['sh', 'el', 'wr'], keys: ['sh', 'el', 'wr', 'hip'], start: 145, target: 95, dir: 'dec', label: 'Elbow',
    check(lm, s) { const S = SIDE[s]; if (fromVertical(P(lm, S.sh), P(lm, S.hip)) < 30) return 'Hinge forward more — flat back'; } },
  row_seated: { partial: 'Pull handles to your ribs', j: ['sh', 'el', 'wr'], keys: ['sh', 'el', 'wr', 'hip'], start: 145, target: 95, dir: 'dec', label: 'Elbow',
    check(lm, s) { const S = SIDE[s]; if (fromVertical(P(lm, S.sh), P(lm, S.hip)) > 25) return 'Keep torso still — don’t swing'; } },
  pullup: { partial: 'Pull higher — chin over bar', j: ['sh', 'el', 'wr'], keys: ['sh', 'el', 'wr'], start: 145, target: 80, dir: 'dec', label: 'Elbow', both: 'avg',
    check(lm, s, a, st) { if (st.atTarget && lm[L.nose].y > Math.min(lm[L.lWr].y, lm[L.rWr].y)) return 'Pull chin over the bar'; } },
  pulldown: { partial: 'Pull bar to upper chest', j: ['sh', 'el', 'wr'], keys: ['sh', 'el', 'wr'], start: 145, target: 85, dir: 'dec', label: 'Elbow', both: 'avg' },
  pushdown: { partial: 'Lock arms out fully', j: ['sh', 'el', 'wr'], keys: ['sh', 'el', 'wr', 'hip'], start: 85, target: 150, dir: 'inc', label: 'Elbow', both: 'avg',
    check(lm, s) { const S = SIDE[s]; if (angle(P(lm, S.hip), P(lm, S.sh), P(lm, S.el)) > 30) return 'Keep elbows at your sides'; } },
  oh_ext: { partial: 'Lower further behind your head', j: ['sh', 'el', 'wr'], keys: ['sh', 'el', 'wr'], start: 145, target: 80, dir: 'dec', label: 'Elbow',
    check(lm, s) { const S = SIDE[s]; if (lm[S.el].y > lm[S.sh].y) return 'Keep elbows pointing up'; } },
};

function bodyLine(lm, s, endKey, th) {
  const S = SIDE[s]; const sh = P(lm, S.sh), hip = P(lm, S.hip), end = P(lm, S[endKey]);
  const a = angle(sh, hip, end);
  if (a >= th) return null;
  // is hip below (sag) or above (pike) the shoulder→end line?
  const t = (hip.x - sh.x) / ((end.x - sh.x) || 1e-6);
  const lineY = sh.y + t * (end.y - sh.y);
  return hip.y > lineY ? 'Hips sagging — squeeze glutes & core' : 'Hips too high — lower them in line';
}
function symmetry(lm, j, tol, msg) {
  const a = sideAngle(lm, 'l', j), b = sideAngle(lm, 'r', j);
  if (a == null || b == null) return null;
  return Math.abs(a - b) > tol ? msg : null;
}
function wristBelowShoulder(lm) { return lm[L.lWr].y > lm[L.lSh].y && lm[L.rWr].y > lm[L.rSh].y; }
function sideAngle(lm, s, j) {
  const S = SIDE[s]; const ids = j.map(k => S[k]);
  if (!visible(lm, ids, 0.5)) return null;
  return angle(P(lm, ids[0]), P(lm, ids[1]), P(lm, ids[2]));
}

class AngleRepTracker {
  constructor(cfg) { this.cfg = cfg; this.reset(); }
  reset() { this.reps = 0; this.good = 0; this.stage = 'idle'; this.ema = null; this.inRep = false; this.reached = false; this.repWarn = false; this.lastMsg = null; this.events = []; }
  update(lm) {
    const c = this.cfg; let s = bestSide(lm, c.keys);
    const req = c.keys.map(k => SIDE[s][k]);
    if (!visible(lm, req, 0.45)) return { visible: false };
    let a;
    if (c.both) {
      const al = sideAngle(lm, 'l', c.j), ar = sideAngle(lm, 'r', c.j);
      const vals = [al, ar].filter(v => v != null);
      a = vals.length ? (c.both === 'min' ? Math.min(...vals) : vals.reduce((x, y) => x + y, 0) / vals.length) : sideAngle(lm, s, c.j);
    } else a = sideAngle(lm, s, c.j);
    if (a == null) return { visible: false };
    this.ema = this.ema == null ? a : this.ema * 0.5 + a * 0.5;
    a = this.ema;
    const sgn = c.dir === 'dec' ? -1 : 1;
    const v = a * sgn, vStart = c.start * sgn, vTarget = c.target * sgn;
    const progress = Math.max(0, Math.min(1, (v - vStart) / (vTarget - vStart)));
    const atTarget = v >= vTarget, atStart = v <= vStart;
    this.events = [];
    if (this.stage === 'idle') { if (atStart) this.stage = 'ready'; }
    else {
      if (!this.inRep && progress > 0.3) { this.inRep = true; this.reached = false; this.repWarn = false; }
      if (this.inRep && atTarget) this.reached = true;
      if (this.inRep && atStart) {
        if (this.reached) { this.reps++; if (!this.repWarn) this.good++; this.events.push(this.repWarn ? 'rep_bad' : 'rep'); }
        else { this.events.push('partial'); this.partialUntil = Date.now() + 1500; }
        this.inRep = false;
      }
    }
    let warn = c.check ? c.check(lm, s, a, { inRep: this.inRep, atTarget }) : null;
    if (warn && this.inRep) this.repWarn = true;
    let msg = warn, level = warn ? 'bad' : 'good';
    if (!warn) {
      if (this.stage === 'idle') { msg = 'Get into the start position'; level = 'info'; }
      else if (this.events.includes('partial') || Date.now() < (this.partialUntil || 0)) { msg = c.partial || 'Use full range of motion'; level = 'warn'; }
      else if (this.inRep && this.reached) { msg = 'Full range ✓ — now return'; }
      else msg = 'Good form';
    }
    return { visible: true, angle: Math.round(a), progress, reps: this.reps, good: this.good, msg, level, warn, events: this.events, label: c.label, side: s };
  }
}

class PlankTracker {
  constructor() { this.reset(); }
  reset() { this.reps = 0; this.good = 0; this.events = []; }
  update(lm) {
    const s = bestSide(lm, ['sh', 'hip', 'an']); const S = SIDE[s];
    if (!visible(lm, [S.sh, S.hip, S.an], 0.45)) return { visible: false };
    const a = angle(P(lm, S.sh), P(lm, S.hip), P(lm, S.an));
    const horiz = fromVertical(P(lm, S.sh), P(lm, S.an)) > 55;
    const warn = !horiz ? 'Get down into plank position' : bodyLine(lm, s, 'an', 160);
    return { visible: true, holding: horiz && !warn, angle: Math.round(a), progress: Math.min(1, a / 180), msg: warn || 'Perfect line — hold it!', level: warn ? 'bad' : 'good', warn, events: [], label: 'Body', reps: 0, good: 0 };
  }
}

class JacksTracker {
  constructor() { this.reset(); }
  reset() { this.reps = 0; this.good = 0; this.open = false; this.events = []; }
  update(lm) {
    if (!visible(lm, [11, 12, 15, 16, 27, 28], 0.45)) return { visible: false };
    const shW = dist(P(lm, 11), P(lm, 12)); const feet = dist(P(lm, 27), P(lm, 28));
    const armsUp = lm[15].y < lm[11].y && lm[16].y < lm[12].y;
    const armsDown = lm[15].y > lm[11].y + 0.05 && lm[16].y > lm[12].y + 0.05;
    this.events = []; let msg = 'Keep going!', level = 'good', warn = null;
    if (!this.open && armsUp && feet > shW * 1.4) this.open = true;
    else if (this.open && armsDown && feet < shW * 1.1) { this.open = false; this.reps++; this.good++; this.events.push('rep'); }
    if (this.open && !armsUp) { msg = 'Arms all the way up'; level = 'warn'; }
    return { visible: true, reps: this.reps, good: this.good, progress: this.open ? 1 : 0, msg, level, warn, events: this.events, label: 'Jack', angle: Math.round(feet / shW * 100) / 100 };
  }
}

class HighKneesTracker {
  constructor() { this.reset(); }
  reset() { this.reps = 0; this.good = 0; this.up = { l: false, r: false }; this.legLen = 0; this.events = []; }
  update(lm) {
    if (!visible(lm, [23, 24, 25, 26], 0.45)) return { visible: false };
    this.events = []; let maxP = 0;
    for (const s of ['l', 'r']) {
      const S = SIDE[s]; const hip = P(lm, S.hip), kn = P(lm, S.kn);
      this.legLen = Math.max(this.legLen * 0.995, dist(hip, kn));
      const lift = (kn.y - hip.y) / (this.legLen || 1); // 1 = standing, ~0 = thigh horizontal
      maxP = Math.max(maxP, 1 - lift);
      if (!this.up[s] && lift < 0.45) { this.up[s] = true; this.reps++; this.good++; this.events.push('rep'); }
      else if (this.up[s] && lift > 0.75) this.up[s] = false;
    }
    return { visible: true, reps: this.reps, good: this.good, progress: Math.max(0, Math.min(1, maxP)), msg: maxP > 0.4 ? 'Nice knee drive!' : 'Lift knees higher', level: maxP > 0.4 ? 'good' : 'warn', warn: null, events: this.events, label: 'Knee', angle: null };
  }
}

function makeTracker(id) {
  if (id === 'plank') return new PlankTracker();
  if (id === 'jacks') return new JacksTracker();
  if (id === 'highknees') return new HighKneesTracker();
  if (ANGLE_TRACKERS[id]) return new AngleRepTracker(ANGLE_TRACKERS[id]);
  return null;
}

// ---------- camera + model ----------
const PoseCam = {
  landmarker: null, loading: null, gen: 0, stream: null, running: false, video: null, canvas: null, ctx: null, onFrame: null, facing: 'user', lastTs: -1, color: '#c6f432',
  async loadModel(onStatus) {
    if (this.landmarker) return;
    if (this.loading) return this.loading; // de-duplicate concurrent loads
    this.loading = (async () => {
      onStatus && onStatus('Loading AI pose model (first time ~5 MB)…');
      let mod, base;
      for (const u of MP_SOURCES) { try { mod = await import(`${u}/vision_bundle.mjs`); base = u; break; } catch (e) { console.warn('MediaPipe source failed', u, e); } }
      if (!mod || !mod.PoseLandmarker) throw new Error('Could not load the AI engine. Check your internet connection (needed only the first time).');
      const { PoseLandmarker, FilesetResolver } = mod;
      const fileset = await FilesetResolver.forVisionTasks(`${base}/wasm`);
      const model = await fetchModel();
      const opts = d => ({ baseOptions: { modelAssetBuffer: model, delegate: d }, runningMode: 'VIDEO', numPoses: 1,
        minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5, minTrackingConfidence: 0.5 });
      try { this.landmarker = await PoseLandmarker.createFromOptions(fileset, opts('GPU')); }
      catch (e) { console.warn('GPU delegate failed, using CPU', e); this.landmarker = await PoseLandmarker.createFromOptions(fileset, opts('CPU')); }
    })();
    try { await this.loading; } finally { this.loading = null; }
  },
  async start(video, canvas, onFrame, onStatus) {
    const g = ++this.gen; this.running = false; // invalidates any previous loop
    const cancelled = () => g !== this.gen;
    this.video = video; this.canvas = canvas; this.ctx = canvas.getContext('2d'); this.onFrame = onFrame;
    if (!window.isSecureContext) throw new Error('Camera needs a secure (https) link. Open the GitHub Pages URL.');
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera not supported in this browser. Use Chrome or Safari.');
    await this.loadModel(onStatus);
    if (cancelled()) throw new Error('cancelled');
    onStatus && onStatus('Starting camera…');
    this.stopStream();
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: this.facing, width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
    if (cancelled()) { stream.getTracks().forEach(t => t.stop()); throw new Error('cancelled'); }
    this.stream = stream;
    video.srcObject = stream; video.muted = true; video.playsInline = true;
    try { await video.play(); } catch (e) { if (e.name !== 'AbortError') throw e; }
    if (cancelled()) { this.stopStream(); throw new Error('cancelled'); }
    video.parentElement && video.parentElement.classList.toggle('mirror', this.facing === 'user');
    this.running = true; onStatus && onStatus('');
    this.loop(g);
  },
  async flip() { this.facing = this.facing === 'user' ? 'environment' : 'user'; if (this.running) await this.start(this.video, this.canvas, this.onFrame); },
  loop(g) {
    if (!this.running || g !== this.gen) return;
    if (!this.video || !this.video.isConnected) { this.stop(); return; }
    const v = this.video;
    if (v.readyState >= 2 && v.videoWidth) {
      if (this.canvas.width !== v.videoWidth) { this.canvas.width = v.videoWidth; this.canvas.height = v.videoHeight; }
      ASPECT = v.videoWidth / v.videoHeight;
      let ts = performance.now(); if (ts <= this.lastTs) ts = this.lastTs + 1; this.lastTs = ts;
      let res = null;
      try { res = this.landmarker.detectForVideo(v, ts); } catch (e) { console.warn(e); }
      const lm = res?.landmarks?.[0] || null;
      try { this.draw(lm); this.onFrame && this.onFrame(lm); } catch (e) { console.warn(e); }
    }
    requestAnimationFrame(() => this.loop(g));
  },
  draw(lm) {
    const c = this.ctx, w = this.canvas.width, h = this.canvas.height;
    c.clearRect(0, 0, w, h);
    if (!lm) return;
    c.lineWidth = Math.max(3, w / 160); c.strokeStyle = this.color; c.lineCap = 'round';
    for (const [a, b] of CONNECTIONS) {
      if ((lm[a].visibility ?? 1) < 0.4 || (lm[b].visibility ?? 1) < 0.4) continue;
      c.beginPath(); c.moveTo(lm[a].x * w, lm[a].y * h); c.lineTo(lm[b].x * w, lm[b].y * h); c.stroke();
    }
    c.fillStyle = '#fff';
    for (let i = 11; i < 33; i++) {
      if ((lm[i].visibility ?? 1) < 0.4) continue;
      c.beginPath(); c.arc(lm[i].x * w, lm[i].y * h, Math.max(3, w / 140), 0, Math.PI * 2); c.fill();
    }
  },
  stopStream() { if (this.stream) { this.stream.getTracks().forEach(t => t.stop()); this.stream = null; } },
  stop() { this.gen++; this.running = false; this.stopStream(); try { if (this.video) this.video.srcObject = null; if (this.ctx) this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height); } catch (e) { } },
};
