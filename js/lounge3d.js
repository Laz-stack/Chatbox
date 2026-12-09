// Lounge stage: one VRM character standing in a photographed room, alive (breathing, blinking, looking
// at you), with moods, gestures, touch reactions and a talking mouth. Ported from the avatar test bench.
// three.js and three-vrm load only when the Lounge opens (js/vendor, imports rewritten for the CSP).
let lib = null;
async function libs() {
  if (lib) return lib;
  const [THREE, { GLTFLoader }, { VRMLoaderPlugin, VRMUtils }] = await Promise.all([
    import('./vendor/three.module.min.js'),
    import('./vendor/GLTFLoader.js'),
    import('./vendor/three-vrm.module.min.js'),
  ]);
  return (lib = { THREE, GLTFLoader, VRMLoaderPlugin, VRMUtils });
}

// The models and rooms that come with Chatbox (see lounge/CREDITS.txt).
export const MODELS = [
  { key: 'shino', name: 'Shino', look: 'Long black hair, school vest, blue bow', kb: 6160 },
  { key: 'shibu', name: 'Shibu', look: 'Short black hair, school vest, orange bow', kb: 6364 },
  { key: 'vivi', name: 'Vivi', look: 'Brown bob, green apron dress', kb: 6086 },
  { key: 'vita', name: 'Vita', look: 'White hair, horns, teal suit', kb: 5571 },
  { key: 'victoria', name: 'Victoria', look: 'Long blonde hair, red dress', kb: 5998 },
  { key: 'fumiriya', name: 'Fumiriya', look: 'Peach hair, school vest, boy', kb: 7530 },
];
export const ROOMS = [
  { key: 'comfy-cafe', name: 'Cafe', rot: 0.5 },
  { key: 'metro-noord', name: 'Station', rot: 4.71 },
  { key: 'lythwood-room', name: 'Garden window', rot: 2.3 },
  { key: 'hotel-room', name: 'Bedroom', rot: 3.14 },
  { key: 'reading-room', name: 'Reading room', rot: 0 },
  { key: 'wooden-lounge', name: 'Lounge', rot: 0 },
];
export const MOOD_NAMES = { calm: 'Calm', happy: 'Happy', flustered: 'Flustered', sleepy: 'Sleepy', excited: 'Excited', sad: 'Sad', angry: 'Angry' };
export const MOVE_NAMES = { wave: 'Wave', bow: 'Bow', nod: 'Nod', shake: 'Shake head', jump: 'Jump', stretch: 'Stretch', spin: 'Spin', clap: 'Clap', cheer: 'Cheer', tilt: 'Tilt head' };

// ---------- reading the chat ----------
const has = (s, re) => re.test(s);
// What you wrote, as something she reacts to with her body.
export function readYou(text) {
  const s = String(text || '').toLowerCase();
  if (has(s, /\b(pats?|pets?|patting|petting|head ?pats?|ruffles?|strokes?)\b[^.!?]*\b(head|hair)\b|\bhead ?pats?\b|\*pats?\b/)) return 'pet';
  if (has(s, /\b(bonks?|flicks?|smacks?|hits?|chops?)\b/)) return 'guard';
  if (has(s, /\b(pokes?|pinch(es)?|kiss(es)?|boops?)\b[^.!?]*\b(cheeks?|face|nose)\b/)) return 'blush';
  if (has(s, /\b(hugs?|hugging|cuddles?|embraces?|holds? (your|her|his|their) hand)\b/)) return 'blush';
  if (has(s, /high[- ]?five/)) return 'five';
  if (has(s, /\b(idiot|stupid|dummy|baka|shut up|hate you|ugly|loser|annoying)\b/)) return 'hmph';
  if (has(s, /\b(cute|pretty|beautiful|adorable|gorgeous|love you|like you|lovely)\b/)) return 'blush';
  if (has(s, /\btickles?\b/)) return 'cheer';
  if (has(s, /\b(sad|cry|crying|lonely|bad day|tired of|depressed|miss (you|them|her|him))\b/)) return 'sigh';
  if (has(s, /\b(thanks?|thank you|appreciate)\b/)) return 'nod';
  if (has(s, /\bbows?\b/)) return 'bow';
  if (has(s, /^\s*(hi|hello|hey|yo|good (morning|evening))\b|\bwaves?\b/)) return 'wave';
  if (/\?\s*$/.test(s)) return 'tilt';
  return null;
}
const MOOD_WORDS = [
  ['angry', /\b(glares?|glaring|scowls?|huffs?|hmph|tsk|snaps?|furious|angry|annoyed|irritated|clench\w*|crosses (her|his|their) arms|growls?|pouts?)\b/g],
  ['sad', /\b(sighs?|tears?|cry|cries|crying|sobs?|sad|sadly|frowns?|sniffl\w*|lonely|lowers? (her|his|their) gaze|miss (you|them|her|him)|sorry)\b/g],
  ['sleepy', /\b(yawns?|yawning|sleepy|drowsy|tired|nods? off|zzz|rubs? (her|his|their) eyes)\b/g],
  ['flustered', /\b(blush\w*|flustered|stammers?|stutters?|embarrass\w*|shy|shyly|fidget\w*|looks? away|u-?um|n-no)\b|\b(\w)-\2\w/g],
  ['excited', /\b(gasps?|squeal\w*|bounc\w*|cheers?|yay|excited|eyes (light|sparkle)\w*|jumps? up and down|can't wait)\b|!{2,}/g],
  ['happy', /\b(smiles?|smiling|grins?|grinning|laughs?|laughing|giggl\w*|beams?|beaming|happy|happily|chuckles?|hehe|warmly|welcome)\b/g],
];
const MOVE_WORDS = [['wave', /\bwav(es?|ing)\b/], ['bow', /\bbow(s|ing)?\b/], ['nod', /\bnod(s|ding)?\b(?! off)/], ['shake', /\bshak(es?|ing) (her|his|their) head\b/], ['jump', /\b(jumps?|hops?|leaps?)\b(?! up and down)/], ['stretch', /\bstretch(es|ing)?\b/], ['spin', /\b(spins?|twirls?)\b/], ['clap', /\bclap(s|ping)?\b/], ['five', /high[- ]?five/], ['cheeks', /\b(covers? (her|his|their) (face|cheeks)|hides? (her|his|their) face)\b/], ['hmph', /\bstomps?\b/]];
// The hidden note the Lounge asks for at the end of a reply: [mood: happy, move: wave]
export const NOTE = /\[\s*mood\s*:\s*([a-z]+)\s*(?:[,;]\s*move\s*:\s*([a-z -]+?)\s*)?\]\s*$/i;
export const stripNote = (t) => String(t || '').replace(NOTE, '').trimEnd();
// Their reply: the mood and move it shows (from the note, else from the words).
export function readThem(text) {
  const t = String(text || '');
  const note = t.match(NOTE);
  const clean = stripNote(t);
  let mood = null;
  let move = null;
  if (note) {
    const m = note[1].toLowerCase();
    const mv = (note[2] || '').toLowerCase().replace(/[\s-]+/g, '');
    if (MOODS[m]) mood = m;
    const key = { highfive: 'five', shakehead: 'shake', none: '' }[mv] ?? mv;
    if (GESTURES[key]) move = key;
  }
  const s = clean.toLowerCase();
  const acts = (clean.match(/\*[^*]+\*/g) || []).join(' ').toLowerCase();
  if (!mood) {
    let best = null;
    let top = 0;
    for (const [m, re] of MOOD_WORDS) {
      const score = (acts.match(re) || []).length * 2 + (s.match(re) || []).length;
      if (score > top) (top = score), (best = m);
    }
    mood = best || 'calm';
  }
  if (!move) for (const [g, re] of MOVE_WORDS) if (re.test(acts || s)) { move = g; break; }
  return { clean, mood, move };
}

// ---------- body ----------
const MOODS = {
  calm: { e: {}, live: 1 },
  happy: { e: { happy: 0.85 }, live: 1.2 },
  flustered: { e: { happy: 0.35, surprised: 0.4 }, live: 1.5, tilt: 0.12, lookAway: true },
  sleepy: { e: { relaxed: 0.7, blink: 0.45 }, live: 0.5, droop: 0.18, noBlink: true },
  excited: { e: { happy: 0.75, surprised: 0.35 }, live: 2.2, bounce: true },
  sad: { e: { sad: 0.85 }, live: 0.6, droop: 0.12 },
  angry: { e: { angry: 0.8 }, live: 0.8 },
};
const FACE = ['happy', 'angry', 'sad', 'relaxed', 'surprised'];
const PET_FACE = { happy: 0.7, relaxed: 0.5 };
const REACT = { calm: 'nod', happy: 'clap', excited: 'cheer', flustered: 'cheeks', sleepy: 'yawn', sad: 'sigh', angry: 'hmph' };
const VOWELS = ['aa', 'ih', 'ou', 'ee', 'oh'];
const SIDES = ['left', 'right'];
const FINGERS = ['Thumb', 'Index', 'Middle', 'Ring', 'Little'].flatMap((f) => ['Proximal', 'Intermediate', 'Distal'].map((j) => f + j));
const mir = (v) => [v[0], -v[1], -v[2]];
// Poses are written for the left side in VRM 1.0 bone space (x: swing, y: twist/bend, z: up/down); the right side is mirrored.
function pose(spec) {
  const out = {};
  for (const s of SIDES) {
    const a = s === 'left' ? spec.arm : spec.armR || spec.arm;
    const f = s === 'left' ? (x) => x : mir;
    out[s + 'UpperArm'] = f(a[0]);
    out[s + 'LowerArm'] = f(a[1]);
    out[s + 'Hand'] = f(a[2] || [0, 0, 0]);
    out[s + 'Shoulder'] = f(spec.shoulder || [0, 0, 0]);
    const c = s === 'left' ? spec.curl ?? 0.25 : spec.curlR ?? spec.curl ?? 0.25;
    for (const n of FINGERS) out[s + n] = n.startsWith('Thumb') ? f([0, -c * 0.4, 0]) : f([0, 0, -c]);
  }
  out.spine = spec.spine || [0, 0, 0];
  out.chest = spec.chest || [0, 0, 0];
  out.neck = spec.neck || [0, 0, 0];
  out.head = spec.head || [0, 0, 0];
  for (const s of SIDES) {
    out[s + 'UpperLeg'] = spec.leg || [0, 0, 0];
    out[s + 'LowerLeg'] = spec.knee || [0, 0, 0];
    out[s + 'Foot'] = spec.foot || [0, 0, 0];
  }
  return out;
}
const POSES = {
  rest: pose({ arm: [[0, 0, -1.25], [0, -0.3, 0], [0, 0, 0.1]] }),
  together: pose({ arm: [[-0.25, 0, -1.15], [0.85, -1.35, 0], [0, 0, 0]], shoulder: [0, 0, 0.12], curl: 0.5 }),
  low: pose({ arm: [[-0.1, 0, -1.2], [0.6, -0.8, 0], [0, 0, 0]], curl: 0.45, spine: [0.1, 0, 0], chest: [0.08, 0, 0] }),
  hips: pose({ arm: [[0.2, 0, -0.9], [1.3, -1.7, 0], [0, 0, 0.3]], curl: 0.9, chest: [-0.05, 0, 0] }),
  fists: pose({ arm: [[-0.35, 0, -1.05], [0.5, -2.0, 0], [0, 0, 0]], curl: 1.3 }),
  limp: pose({ arm: [[0.05, 0, -1.38], [0, -0.1, 0], [0, 0, 0.15]], curl: 0.15, spine: [0.08, 0, 0] }),
};
const MOOD_POSE = { calm: 'rest', happy: 'rest', flustered: 'together', sleepy: 'limp', excited: 'fists', sad: 'low', angry: 'hips' };
const sm = (t) => t * t * (3 - 2 * t);
// Gestures: f(t, st) for t in 0..1 of the gesture's length returns pose bits, extra rotations, a lift and a face.
const GESTURES = {
  wave: { len: 2.6, f: (t) => ({ p: pose({ arm: [[0, 0, -1.25], [0, -0.3, 0]], armR: [[0, 0.25, -0.15], [0, 0, 1.35 + Math.sin(t * 26) * 0.35], [0, 0, 0]], curlR: 0.05 }) }) },
  bow: { len: 2.2, f: (t) => { const k = Math.sin(Math.min(1, t * 1.25) * Math.PI); return { p: pose({ arm: [[-0.15, 0, -1.2], [0.8, -1.1, 0]], curl: 0.4, spine: [0.45 * k, 0, 0], chest: [0.15 * k, 0, 0], neck: [0.2 * k, 0, 0] }) }; } },
  nod: { len: 1.3, f: (t) => ({ add: { neck: [Math.sin(t * Math.PI * 4) * 0.22 * (1 - t), 0, 0] } }) },
  shake: { len: 1.4, f: (t) => ({ add: { neck: [0, Math.sin(t * Math.PI * 6) * 0.3 * (1 - t), 0] } }) },
  jump: { len: 1.5, f: (t) => {
    const crouch = t < 0.25 ? sm(t / 0.25) : t < 0.35 ? 1 - sm((t - 0.25) / 0.1) : t > 0.75 ? Math.sin(((t - 0.75) / 0.25) * Math.PI) * 0.7 : 0;
    const air = t > 0.32 && t < 0.78 ? Math.sin(((t - 0.32) / 0.46) * Math.PI) : 0;
    return { hipsY: air * 0.28 - crouch * 0.12, p: pose({ arm: [[-0.2 * air, 0, -1.25 + air * 1.9], [0, -0.3, 0]], curl: 0.6, leg: [-0.9 * crouch - 0.3 * air, 0, 0], knee: [1.6 * crouch + 0.5 * air, 0, 0], foot: [-0.6 * crouch, 0, 0], spine: [0.25 * crouch, 0, 0] }) };
  } },
  stretch: { len: 3.2, f: (t) => { const k = sm(Math.min(1, t * 2.5)) * (t > 0.75 ? 1 - sm((t - 0.75) / 0.25) : 1); return { p: pose({ arm: [[-0.1, 0, -1.25 + 2.85 * k], [0, -0.3 + 0.1 * k, 0]], curl: 0.1, chest: [-0.18 * k, 0, 0], spine: [-0.08 * k, 0, 0], head: [-0.2 * k, 0, 0] }) }; } },
  spin: { len: 1.6, f: (t) => ({ turn: sm(t) * Math.PI * 2, p: pose({ arm: [[0, 0, -0.7], [0, -0.3, 0]], curl: 0.2 }) }) },
  yawn: { len: 2.6, f: (t) => { const k = Math.sin(Math.min(1, t * 1.1) * Math.PI); return { p: pose({ arm: [[0.05, 0, -1.38], [0, -0.1, 0]], armR: [[-0.75 * k, 0, -1.25 + 0.1 * k], [0.9 * k, -2.25 * k - 0.1, 0], [0, 0, 0]], curl: 0.15, curlR: 0.3, head: [-0.25 * k, 0, 0] }), yawn: k }; } },
  cheeks: { len: 2.4, f: (t) => { const k = Math.min(1, t / 0.15, (1 - t) / 0.2); return { p: pose({ arm: [[-0.8, 0, -1.3], [-0.15, -2.3, 0], [0, 0, -0.3]], curl: 0.2, shoulder: [0, 0, 0.15], neck: [0.12, 0.35 * k, 0], head: [0, 0, 0.1] }), face: { happy: 0.3, surprised: 0.6 } }; } },
  guard: { len: 1.8, f: (t) => { const k = Math.min(1, t / 0.08); return { p: pose({ arm: [[-0.3, 0, 0.75], [0, -0.4, 1.45], [0, 0, 0]], curl: 0.3, neck: [0.3 * k, 0, 0], spine: [0.1, 0, 0], shoulder: [0, 0, 0.12] }), hipsY: -0.03 * Math.sin(Math.min(1, t * 3) * Math.PI), face: t < 0.45 ? { blink: 1, angry: 0.2, surprised: 0.3 } : { angry: 0.45, sad: 0.2 } }; } },
  five: { len: 1.8, f: (t, st) => { const hit = t > 0.35 && t < 0.5 ? Math.sin(((t - 0.35) / 0.15) * Math.PI) : 0; const a = [[-1.3 - 0.15 * hit, 0, -1.45], [0, -0.9, 0], [0, 0, 0]]; const r = [[0, 0, -1.25], [0, -0.3, 0]]; return { p: pose(st.fiveSide ? { arm: r, armR: a, curlR: 0 } : { arm: a, armR: r, curl: 0 }), face: { happy: 0.9, surprised: hit * 0.3 }, hipsY: hit * 0.02 }; } },
  clap: { len: 1.6, f: (t) => { const c = Math.abs(Math.sin(t * Math.PI * 5)); return { p: pose({ arm: [[-0.55, 0, -1.05], [1.25 - c * 0.35, -1.55, 0], [0, 0, 0]], curl: 0.05 }), face: { happy: 1 }, hipsY: Math.abs(Math.sin(t * Math.PI * 2.5)) * 0.03 }; } },
  cheer: { len: 1.6, f: (t) => { const air = t > 0.2 && t < 0.7 ? Math.sin(((t - 0.2) / 0.5) * Math.PI) : 0; const crouch = t < 0.2 ? Math.sin((t / 0.2) * Math.PI) : 0; return { hipsY: air * 0.3 - crouch * 0.1, p: pose({ arm: [[-0.2, 0, 0.9 * Math.min(1, t * 4)], [0, -0.2, 0.3]], curl: 1.2, leg: [-0.7 * crouch - 0.35 * air, 0, 0], knee: [1.3 * crouch + 0.6 * air, 0, 0], foot: [-0.4 * crouch, 0, 0] }), face: { happy: 1, surprised: 0.3 } }; } },
  sigh: { len: 2.4, f: (t) => { const k = Math.sin(t * Math.PI); return { add: { chest: [0.15 * k - 0.08 * Math.max(0, 1 - t * 4), 0, 0], neck: [0.3 * k, 0, 0], leftShoulder: [0, 0, -0.1 * k], rightShoulder: [0, 0, 0.1 * k] }, face: { sad: 0.9, blink: 0.4 * k } }; } },
  hmph: { len: 2.2, f: (t) => { const s = t < 0.15 ? Math.sin((t / 0.15) * Math.PI) : 0; const k = Math.min(1, t / 0.12, (1 - t) / 0.2); return { p: pose({ arm: [[0.2, 0, -0.9], [1.3, -1.7, 0], [0, 0, 0.3]], curl: 0.9, neck: [-0.15 * k, 0.65 * k, 0], head: [0, 0, -0.08 * k] }), add: { rightUpperLeg: [-0.35 * s, 0, 0], rightLowerLeg: [0.5 * s, 0, 0] }, hipsY: s * 0.02, face: { angry: 0.9, blink: t > 0.2 && t < 0.7 ? 0.6 : 0 } }; } },
  startle: { len: 1.3, f: (t) => { const k = Math.sin(Math.min(1, t * 1.4) * Math.PI); return { add: { spine: [-0.12 * k, 0, 0], chest: [-0.08 * k, 0, 0], leftShoulder: [0, 0, 0.1 * k], rightShoulder: [0, 0, -0.1 * k], leftUpperArm: [-0.2 * k, 0, 0.15 * k], rightUpperArm: [-0.2 * k, 0, -0.15 * k] }, face: { surprised: 0.8 * k } }; } },
  tilt: { len: 1.6, f: (t) => { const k = Math.sin(t * Math.PI); return { add: { head: [0, 0, 0.22 * k], neck: [0, 0.1 * k, 0] }, face: { surprised: 0.25 * k } }; } },
  beat: { len: 1.1, f: (t, st) => { const k = Math.sin(t * Math.PI); const a = [[-0.45 * k, 0, -1.2], [0.4 * k, -0.3 - 1.1 * k, 0], [0, 0, 0]]; const r = [[0, 0, -1.25], [0, -0.3, 0]]; return { p: pose(st.beatSide ? { arm: r, armR: a, curlR: 0.2 } : { arm: a, armR: r, curl: 0.2 }), weight: 0.85 }; } },
};
export const GESTURE_KEYS = Object.keys(GESTURES);

// Framings: where the camera sits for the Lounge home (whole figure, room around) and a room (closer).
const VIEWS = {
  home: { ty: (h) => h - 0.12, dist: 2.3, fov: 40 },
  room: { ty: (h) => h - 0.3, dist: 2.1, fov: 40 },
};

// Make a stage inside `host` (a positioned element). Resolves once three.js is ready (not the model).
export async function createStage(host, { onTouch = () => {}, onHeart } = {}) {
  const { THREE, GLTFLoader, VRMLoaderPlugin, VRMUtils } = await libs();
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const canvas = renderer.domElement;
  canvas.className = 'lg-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  host.prepend(canvas);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 0.05, 60);
  // Anime look: one soft front light and even fill, so the model's own cel shading does the work.
  scene.add(new THREE.AmbientLight(0xffffff, 1.0));
  const key = new THREE.DirectionalLight(0xffffff, 1.1);
  key.position.set(0.3, 1.2, 2);
  scene.add(key);
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.42, 48), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35 }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.002;
  scene.add(shadow);
  const lookTarget = new THREE.Object3D();
  camera.add(lookTarget);
  scene.add(camera);

  const loader = new GLTFLoader();
  loader.register((p) => new VRMLoaderPlugin(p));

  let vrm = null;
  let headY = 1.4;
  let hipsY = 0;
  let view = 'home';
  let mood = 'calm';
  let alive = true;
  let loading = 0;
  const st = { fiveSide: 0, beatSide: 0 };
  const weights = {};
  const basePose = {};
  const cur = {};
  let hipsShift = 0;
  let gesture = null;
  let queueMove = null;
  let nextBeat = 0;
  let nextYawn = 6;
  let petW = 0;
  let petting = false;
  let petLinger = 0;
  let petSide = 1;
  let autoPetUntil = 0;
  let nextHeart = 0;
  let blushW = 0;
  let blushUntil = 0;
  let blushMats = [];
  let focusUntil = 0;
  const focus = new THREE.Vector3();
  let touch = null;
  let taps = [];
  let pointer = { x: 0, y: 0, t: -10 };
  let speaking = false;
  let speakUntil = 0;
  const mouth = { v: 'aa', w: 0, next: 0 };
  let blinkAt = 2;
  let blinkT = -1;
  let el = 0;

  const bone = (n) => vrm?.humanoid?.getNormalizedBoneNode(n);
  const wp = (n) => bone(n)?.getWorldPosition(new THREE.Vector3());
  const ease = (a, b, k) => a + (b - a) * k;
  const play = (name) => GESTURES[name] && (gesture = { name, t: 0 });

  function frame() {
    const v = VIEWS[view];
    const ty = v.ty(headY);
    camera.fov = v.fov;
    camera.updateProjectionMatrix();
    camera.position.set(0, ty + 0.05 * v.dist, v.dist);
    camera.lookAt(0, ty, 0);
  }
  function resize() {
    const w = host.clientWidth;
    const h = host.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // Narrow phones: keep the whole figure in by widening the view a little.
    camera.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(host);
  resize();
  frame();

  // Anime look on MToon materials: crisper shadow edge, even light.
  function look() {
    vrm?.scene.traverse((o) => {
      if (!o.isMesh) return;
      (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => {
        if (!m?.isMToonMaterial) return;
        m.shadingToonyFactor = 0.97;
        m.shadingShiftFactor = -0.15;
        m.giEqualizationFactor = 0.9;
      });
    });
  }

  // Blush: two soft pink patches that ride on the head bone.
  const ray = new THREE.Raycaster();
  function addBlush() {
    blushMats = [];
    const head = bone('head');
    if (!head) return;
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(32, 32, 2, 32, 32, 30);
    gr.addColorStop(0, 'rgba(255,90,120,1)');
    gr.addColorStop(1, 'rgba(255,90,120,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c);
    const f = vrm.meta?.metaVersion === '0' ? -1 : 1;
    const hp = head.getWorldPosition(new THREE.Vector3());
    for (const sx of [-1, 1]) {
      const m = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
      const q = new THREE.Mesh(new THREE.PlaneGeometry(0.05, 0.03), m);
      ray.set(hp.clone().add(new THREE.Vector3(sx * 0.032, 0.045, 0.3)), new THREE.Vector3(0, 0, -1));
      const hit = ray.intersectObject(vrm.scene, true).find((h) => /face|skin|body/i.test(h.object.material?.name || '') || /face/i.test(h.object.name));
      const z = hit ? hit.point.z - hp.z + 0.004 : 0.085;
      q.position.set(sx * 0.032 * f, 0.045, z * f);
      if (f < 0) q.rotation.y = Math.PI;
      head.add(q);
      blushMats.push(m);
    }
  }

  // ---------- loading ----------
  async function fetchModel(key, onProgress) {
    const m = MODELS.find((x) => x.key === key);
    if (!m) throw new Error('That model isn’t here any more.');
    const res = await fetch(`lounge/models/${key}.vrm`);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const total = +res.headers.get('content-length') || m.kb * 1024;
    const reader = res.body.getReader();
    const parts = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      got += value.length;
      onProgress?.(Math.min(0.99, got / total));
    }
    return new Blob(parts).arrayBuffer();
  }
  // src: a built-in model key, or a Blob/File of your own .vrm.
  async function load(src, { onProgress } = {}) {
    const my = ++loading;
    const buf = typeof src === 'string' ? await fetchModel(src, onProgress) : await src.arrayBuffer();
    if (my !== loading || !alive) return false;
    const gltf = await loader.parseAsync(buf, '');
    if (my !== loading || !alive) return false;
    const v = gltf.userData.vrm;
    if (!v) throw new Error('That file has no VRM character in it.');
    if (vrm) {
      scene.remove(vrm.scene);
      VRMUtils.deepDispose(vrm.scene);
    }
    VRMUtils.removeUnnecessaryVertices(gltf.scene);
    VRMUtils.combineSkeletons(gltf.scene);
    VRMUtils.rotateVRM0(v);
    vrm = v;
    v.scene.traverse((o) => (o.frustumCulled = false));
    scene.add(v.scene);
    if (v.lookAt) v.lookAt.target = lookTarget;
    for (const k in cur) delete cur[k];
    for (const k in basePose) delete basePose[k];
    gesture = null;
    hipsY = bone('hips')?.position.y || 0;
    v.update(0);
    const head = bone('head');
    headY = head ? head.getWorldPosition(new THREE.Vector3()).y + 0.06 : 1.4;
    frame();
    look();
    addBlush();
    return true;
  }

  let roomKey = null;
  function setRoom(key2, rot = 0) {
    if (key2 === roomKey) return Promise.resolve();
    roomKey = key2;
    if (!key2) {
      scene.background = null;
      return Promise.resolve();
    }
    return new Promise((ok) =>
      new THREE.TextureLoader().load(
        `lounge/rooms/${key2}.jpg`,
        (t) => {
          if (roomKey !== key2 || !alive) return t.dispose(), ok();
          t.mapping = THREE.EquirectangularReflectionMapping;
          t.colorSpace = THREE.SRGBColorSpace;
          scene.background?.dispose?.();
          scene.background = t;
          scene.backgroundRotation.y = rot;
          ok();
        },
        undefined,
        () => ok()
      )
    );
  }

  // ---------- touch ----------
  const ndc = new THREE.Vector2();
  function hitAt(e) {
    if (!vrm) return null;
    const r = host.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -(((e.clientY - r.top) / r.height) * 2 - 1));
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObject(vrm.scene, true).find((h) => h.object.visible);
    return hit ? hit.point.clone() : null;
  }
  function zoneOf(p) {
    const head = wp('head');
    for (const s of SIDES) {
      const h = wp(s + 'Hand');
      if (h && h.distanceTo(p) < 0.13) return s + 'Hand';
    }
    if (head && p.y > head.y - 0.04 && Math.hypot(p.x - head.x, p.z - head.z) < 0.2) {
      const front = (p.z - head.z) * Math.cos(vrm.scene.rotation.y - (vrm.meta?.metaVersion === '0' ? Math.PI : 0));
      return p.y > head.y + 0.115 || front < 0.035 ? 'head' : 'face';
    }
    return 'body';
  }
  function heartAt(x, y) {
    const r = host.getBoundingClientRect();
    const h = document.createElement('span');
    h.className = 'lg-heart';
    h.style.left = x - r.left + (Math.random() * 30 - 15) + 'px';
    h.style.top = y - r.top - 20 + 'px';
    h.innerHTML = '<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.6 4.5c2.1 0 3.6 1.2 4.4 2.6.8-1.4 2.3-2.6 4.4-2.6 3.6 0 5.7 3.9 4.2 7.3C19.5 16.4 12 21 12 21z" fill="currentColor" stroke="#0A0A0A" stroke-width="1.5"/></svg>';
    host.append(h);
    setTimeout(() => h.remove(), 1300);
    onHeart?.();
  }
  const onMove = (e) => {
    const r = host.getBoundingClientRect();
    pointer = { x: ((e.clientX - r.left) / r.width) * 2 - 1, y: -(((e.clientY - r.top) / r.height) * 2 - 1), t: performance.now() / 1000 };
    if (!touch) return;
    touch.moved += Math.abs(e.clientX - touch.lx) + Math.abs(e.clientY - touch.ly);
    touch.lx = e.clientX;
    touch.ly = e.clientY;
    if (touch.zone === 'head' || touch.zone === 'face') {
      if (touch.moved > 40 && !petting) {
        petting = true;
        petSide = e.clientX > r.left + r.width / 2 ? -1 : 1;
        gesture = null;
        onTouch('pet');
      }
      if (petting && el > (touch.heart || 0)) heartAt(e.clientX, e.clientY), (touch.heart = el + 0.35);
    }
  };
  const onDown = (e) => {
    const p = hitAt(e);
    if (!p) return;
    touch = { x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, t: el, zone: zoneOf(p), p, moved: 0 };
    try {
      host.setPointerCapture(e.pointerId);
    } catch {}
  };
  const onUp = () => {
    if (!touch) return;
    const tc = touch;
    touch = null;
    if (petting) return void ((petting = false), (petLinger = el + 1.4));
    if (tc.moved > 14 || el - tc.t > 0.6) return;
    focus.copy(tc.p);
    focusUntil = el + 2.2;
    if (tc.zone === 'head') {
      taps = taps.filter((t) => el - t < 3);
      taps.push(el);
      if (taps.length >= 3) (taps = []), play('hmph'), onTouch('bonk3');
      else play('guard'), onTouch('bonk');
    } else if (tc.zone === 'face') (blushUntil = el + 3), play('cheeks'), onTouch('cheek');
    else if (tc.zone === 'leftHand' || tc.zone === 'rightHand') (st.fiveSide = tc.zone === 'rightHand' ? 1 : 0), play('five'), onTouch('five');
    else play('startle'), onTouch('poke');
  };
  host.addEventListener('pointermove', onMove);
  host.addEventListener('pointerdown', onDown);
  host.addEventListener('pointerup', onUp);
  host.addEventListener('pointercancel', onUp);

  // ---------- motion ----------
  function body(dt, M, lx, ly) {
    const k = vrm.meta?.metaVersion === '0' ? -1 : 1;
    const target = POSES[MOOD_POSE[mood]] || POSES.rest;
    for (const n in target) {
      const b = basePose[n] || (basePose[n] = target[n].slice());
      for (let i = 0; i < 3; i++) b[i] = ease(b[i], target[n][i], Math.min(1, dt * 4));
    }
    const want = {};
    for (const n in basePose) want[n] = basePose[n].slice();
    const live = M.live;
    const add = (n, v) => {
      const w = want[n] || (want[n] = [0, 0, 0]);
      w[0] += v[0];
      w[1] += v[1];
      w[2] += v[2];
    };
    const shift = Math.sin(el * 0.55);
    add('chest', [Math.sin(el * 1.6) * 0.025, 0, 0]);
    add('spine', [M.droop || 0, 0, -shift * 0.04 * live]);
    add('hips', [0, Math.sin(el * 0.35) * 0.06 * live, shift * 0.05 * live]);
    add('leftUpperLeg', [0, 0, -shift * 0.05 * live]);
    add('rightUpperLeg', [0, 0, -shift * 0.05 * live]);
    add('leftLowerLeg', [Math.max(0, -shift) * 0.12 * live, 0, 0]);
    add('rightLowerLeg', [Math.max(0, shift) * 0.12 * live, 0, 0]);
    add('leftUpperArm', [Math.sin(el * 0.9) * 0.05 * live, 0, Math.sin(el * 1.6) * 0.02]);
    add('rightUpperArm', [Math.sin(el * 0.9 + 1.7) * 0.05 * live, 0, -Math.sin(el * 1.6) * 0.02]);
    if (mood === 'flustered') add('leftLowerArm', [Math.sin(el * 3.1) * 0.12, 0, 0]), add('rightLowerArm', [Math.sin(el * 2.7) * 0.12, 0, 0]);
    if (mood === 'angry') add('leftFoot', [Math.max(0, Math.sin(el * 7)) * -0.25, 0, 0]);
    add('neck', [-ly * 0.25 + (M.droop || 0) * 0.8, lx * 0.4, 0]);
    add('head', [0, 0, (M.tilt || 0) + Math.sin(el * 0.9) * 0.03 * live]);
    if (speaking && !gesture && el > nextBeat) (st.beatSide = (Math.random() * 2) | 0), play('beat'), (nextBeat = el + 1.3 + Math.random() * 1.6);
    if (mood === 'sleepy' && !gesture && !speaking && el > nextYawn) play('yawn'), (nextYawn = el + 9 + Math.random() * 6);
    let lift = M.bounce ? Math.abs(Math.sin(el * 5)) * 0.03 : 0;
    let turn = 0;
    let yawnW = 0;
    let gFace = null;
    let gFaceW = 0;
    if (petW > 0.01) add('neck', [-0.12 * petW, 0, 0]), add('head', [0, 0, 0.16 * petW * (petSide || 1)]), add('spine', [0, 0, Math.sin(el * 2.2) * 0.04 * petW]), add('chest', [-0.05 * petW, 0, 0]);
    if (gesture) {
      const G = GESTURES[gesture.name];
      gesture.t += dt / G.len;
      if (gesture.t >= 1) {
        gesture = null;
        if (queueMove) play(queueMove), (queueMove = null);
      } else {
        const t = gesture.t;
        const r = G.f(t, st);
        const w = (r.weight ?? 1) * Math.min(1, t / 0.12, (1 - t) / 0.12);
        if (r.p) for (const n in r.p) {
          const a = want[n] || (want[n] = [0, 0, 0]);
          for (let i = 0; i < 3; i++) a[i] += (r.p[n][i] - a[i]) * w;
        }
        if (r.add) for (const n in r.add) add(n, r.add[n]);
        if (r.hipsY) lift += r.hipsY;
        if (r.turn) turn = r.turn;
        if (r.yawn) yawnW = r.yawn;
        if (r.face) (gFace = r.face), (gFaceW = w);
      }
    }
    for (const n in want) {
      const b = bone(n);
      if (!b) continue;
      const c = cur[n] || (cur[n] = [0, 0, 0]);
      for (let i = 0; i < 3; i++) c[i] = ease(c[i], want[n][i], Math.min(1, dt * 12));
      b.rotation.set(c[0] * k, c[1], c[2] * k);
    }
    hipsShift = ease(hipsShift, lift, Math.min(1, dt * 14));
    const hips = bone('hips');
    if (hips) (hips.position.y = hipsY + hipsShift), (hips.position.x = shift * 0.012 * live);
    vrm.scene.rotation.y = (vrm.meta?.metaVersion === '0' ? Math.PI : 0) + turn;
    return { yawnW, gFace, gFaceW };
  }

  const clock = new THREE.Clock();
  let raf = 0;
  let running = false;
  const listeners = new Set();
  function tick() {
    raf = requestAnimationFrame(tick);
    const dt = Math.min(clock.getDelta(), 0.05);
    el += dt;
    if (vrm) {
      const M = MOODS[mood];
      const em = vrm.expressionManager;
      const recent = performance.now() / 1000 - pointer.t < 2.5 && !touch;
      const lx = recent ? pointer.x * 0.6 : M.lookAway ? 0.45 + Math.sin(el * 0.5) * 0.05 : Math.sin(el * 0.3) * 0.05;
      const ly = recent ? pointer.y * 0.4 : M.lookAway ? -0.25 : M.droop ? -0.2 : 0;
      lookTarget.position.set(lx, ly, -1);
      if (el < focusUntil) lookTarget.position.copy(camera.worldToLocal(focus.clone()));
      if (el < autoPetUntil && el > nextHeart) {
        const p = api.headPoint(0.2);
        if (p) {
          const r = host.getBoundingClientRect();
          heartAt(r.left + p.x, r.top + p.y);
        }
        nextHeart = el + 0.4;
      }
      petW = ease(petW, petting || el < petLinger ? 1 : 0, Math.min(1, dt * 5));
      const { yawnW, gFace, gFaceW } = body(dt, M, lx, ly);
      blushW = ease(blushW, Math.max(el < blushUntil ? 1 : 0, mood === 'flustered' ? 0.6 : 0, petW * 0.5), Math.min(1, dt * 4));
      blushMats.forEach((m) => (m.opacity = blushW * 0.55));
      if (em) {
        for (const n of FACE) {
          let t = M.e[n] || 0;
          if (gFace) t += ((gFace[n] || 0) - t) * gFaceW;
          if (petW > 0.01) t += ((PET_FACE[n] || 0) - t) * petW;
          weights[n] = ease(weights[n] || 0, t, 0.15);
          em.setValue(n, weights[n]);
        }
        let bw = M.e.blink || 0;
        if (gFace?.blink !== undefined) bw += (gFace.blink - bw) * gFaceW;
        if (!M.noBlink && !(gFace?.blink > 0.5 && gFaceW > 0.5)) {
          if (blinkT < 0 && el > blinkAt) blinkT = 0;
          if (blinkT >= 0) {
            blinkT += dt;
            const kk = blinkT / 0.16;
            bw = kk < 0.5 ? kk * 2 : Math.max(0, 2 - kk * 2);
            if (blinkT > 0.16) (blinkT = -1), (blinkAt = el + 2 + Math.random() * 3);
          }
        }
        weights.blink = ease(weights.blink || 0, bw, M.noBlink ? 0.1 : 1);
        em.setValue('blink', weights.blink);
        const now = performance.now() / 1000;
        if (speaking && now > speakUntil) speaking = false;
        if (speaking && el > mouth.next) (mouth.v = VOWELS[(Math.random() * VOWELS.length) | 0]), (mouth.w = Math.random() < 0.12 ? 0.05 : 0.45 + Math.random() * 0.5), (mouth.next = el + 0.07 + Math.random() * 0.08);
        for (const v of VOWELS) {
          weights[v] = ease(weights[v] || 0, speaking && v === mouth.v ? mouth.w : v === 'oh' ? yawnW * 0.9 : 0, 0.35);
          em.setValue(v, weights[v]);
        }
      }
      vrm.update(dt);
    }
    renderer.render(scene, camera);
    listeners.forEach((f) => f());
  }
  const start = () => {
    if (running || !alive) return;
    running = true;
    clock.getDelta();
    tick();
  };
  const stop = () => {
    running = false;
    cancelAnimationFrame(raf);
  };
  // Nothing renders while the app is in the background.
  const vis = () => (document.hidden ? stop() : start());
  document.addEventListener('visibilitychange', vis);
  start();

  const v3 = new THREE.Vector3();
  const api = {
    load,
    setRoom,
    get loaded() {
      return !!vrm;
    },
    get mood() {
      return mood;
    },
    // A new mood eases in, with a small reaction when it changes (a clap for happy, a sigh for sad…).
    setMood(m, quiet = false) {
      if (!MOODS[m]) return;
      if (!quiet && m !== mood && vrm && REACT[m]) {
        if (gesture) queueMove = REACT[m];
        else play(REACT[m]);
      }
      mood = m;
    },
    play(name) {
      if (!vrm || !GESTURES[name]) return;
      if (gesture) queueMove = name;
      else play(name);
    },
    // A reaction to something you wrote (readYou's result).
    react(act) {
      if (!vrm || !act) return;
      if (act === 'pet') (petLinger = el + 2.6), (autoPetUntil = el + 2.4), (petSide = 1), (gesture = null);
      else if (act === 'blush') (blushUntil = el + 3.5), play('cheeks');
      else if (act === 'five') (st.fiveSide = 1), play('five');
      else play(act);
    },
    // The mouth moves for about as long as the line takes to read.
    speak(text) {
      const sec = Math.max(1.5, Math.min(14, String(text || '').length / 14));
      speakUntil = performance.now() / 1000 + sec;
      speaking = true;
    },
    hush() {
      speaking = false;
    },
    setView(v) {
      if (!VIEWS[v]) return;
      view = v;
      frame();
    },
    // Where a point above the top of her head is on screen (px inside the host), for the reply bar.
    headPoint(up = 0.16) {
      const h = wp('head');
      if (!h) return null;
      h.y += up;
      v3.copy(h).project(camera);
      return { x: ((v3.x + 1) / 2) * host.clientWidth, y: ((1 - v3.y) / 2) * host.clientHeight };
    },
    onFrame(f) {
      listeners.add(f);
      return () => listeners.delete(f);
    },
    dispose() {
      alive = false;
      stop();
      ro.disconnect();
      document.removeEventListener('visibilitychange', vis);
      host.removeEventListener('pointermove', onMove);
      host.removeEventListener('pointerdown', onDown);
      host.removeEventListener('pointerup', onUp);
      host.removeEventListener('pointercancel', onUp);
      if (vrm) VRMUtils.deepDispose(vrm.scene);
      scene.background?.dispose?.();
      renderer.dispose();
      renderer.forceContextLoss?.();
      canvas.remove();
      listeners.clear();
    },
  };
  return api;
}
