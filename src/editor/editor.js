// The editor: a studio with the mannequin, handles on its body, the picture's camera and a strip of poses.
import * as T from '../mannequin/three.js';
import {
  Figure,
  LIMBS,
  MIDDLE,
  PARTS,
  HANDS,
  NORMAL,
  RANGES,
  USUAL,
  hasShapes,
  showHand,
} from '../mannequin/figure.js';
import { FOV, aim, fit, viewDir } from '../mannequin/camera.js';
import { guide } from '../mannequin/guides.js';
import { sceneFrom } from '../mannequin/from-points.js';
import { readPose } from '../core/pose.js';
import { currentLanguage, step as scale, t } from '../core/i18n.js';
import presets from '../data/poses.json';

const $ = id => document.getElementById(id);
const tell = text => {
  $('told').textContent = text;
}; // for screen readers only
const nameOf = part => t(`part.${part}`),
  low = text => text.toLocaleLowerCase(currentLanguage());
const LEAST = { forearm: 1, shin: 1 }; // an elbow or a knee is only dragged: no card
const COACH = ['stage.coach_body', 'stage.coach_camera'];
const TURNS = { head: 90, torso: 70, hips: 0, hand: 100, foot: 35 }; // how far a ring turns each way, in degrees; 0 is all the way round
const LEVERS = { hand: ['handle.bend', 0.26], foot: ['handle.bend', 0.3], hips: ['handle.tilt', 0.26] };
const GESTURES = {
  // how the hand is turned in its picture
  relaxed: [0, 50],
  open: [],
  spread: [],
  fist: [0, -15],
  point: [],
  peace: [],
  thumb: [90],
  okay: [0, 25],
  horns: [],
  gun: [90],
  hold: [0, 70],
  claw: [],
};
const DIGITS = ['thumb', 'index', 'middle', 'ring', 'little', 'space']; // the last is how far apart they all are
const APART = DIGITS.length - 1,
  ENDS = { 0: ['finger.out', 'finger.closed'], 5: ['finger.together', 'finger.apart'] },
  digitOf = (f, s, i) => (i === APART ? f.spread(s) : f.curl(s, i));
const words = key => (v, b) => scale(`${key}.${b.sex ? 'man' : 'woman'}`, Math.round((v + 1) * 4));
const percent = v => `${Math.round(v * 100)}%`;
const MEASURES = {
  // of the person, then of the drawing: step, how the value reads
  age: [1, v => t('body.years', { n: v })],
  height: [
    1,
    v =>
      t('body.metres', {
        n: (v / 100).toLocaleString(currentLanguage(), { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
      }),
  ],
  weight: [0.25, words('body.weights')],
  muscle: [0.25, words('body.muscles')],
  head: [0.05, percent],
  legs: [0.05, percent],
  shoulders: [0.05, percent],
};
const USUALLY = b => ({ age: NORMAL.age, height: USUAL[Math.round(b.sex)], weight: 0, muscle: 0 }); // the measures a woman or a man starts with
const DRAWN = ['head', 'legs', 'shoulders'];
const STYLES = {
  realistic: { head: 1, torso: 1, arms: 1, legs: 1, shoulders: 1 },
  chibi: { head: 1.75, torso: 0.65, arms: 0.6, legs: 0.55, shoulders: 0.8 },
};
const styleOf = b =>
  Object.keys(STYLES).find(s => Object.entries(STYLES[s]).every(([m, v]) => Math.abs(b[m] - v) < 0.01));
const SKIN = ['#8fb9bd', '#c596c4'];
const kindOf = part => part.replace(/_[lr]$/, '');
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const wrap = a => ((((a + 180) % 360) + 360) % 360) - 180;
const DEG = 180 / Math.PI;

let options; // what the page was opened with: see openEditor
let figs = [],
  size,
  camera,
  free = null; // free: the camera that looks around, if any
let who = 0,
  part = '',
  fitting = ''; // fitting: what the person's card shows, 'body', 'style' or, for a hand, 'digits'
let past = [],
  future = [],
  now;
let renderer,
  scene,
  lens,
  drop,
  rig,
  sun,
  rim,
  floor,
  dirty = false;
const storage = (() => {
  try {
    const k = 'mcp-pose-try';
    localStorage.setItem(k, k);
    localStorage.removeItem(k);
    return true;
  } catch {
    return false;
  }
})(); // a sandboxed page has none
const read = key => {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
};
const write = (key, value) => {
  try {
    localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}; // a private window may refuse
const ui = { hint: 0, ...read('mcp-pose-ui') };
const KEPT = 'mcp-pose-kept',
  KEPT_MOST = 12;
const mine = [];
function readMine() {
  const kept = read(KEPT);
  mine.splice(
    0,
    mine.length,
    ...(Array.isArray(kept) ? kept.filter(m => typeof m?.name === 'string' && readPose(m.pose)) : []),
  );
}
readMine();
addEventListener('storage', e => {
  if (e.key !== KEPT || !options) return;
  readMine(); // kept or deleted in another editor of this browser
  drawMine();
});
const plain = text => text.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);

// ---- what is said ----
let quiet;
/** Goes away after a while, or with `stay` once the pose changes. `act`: [label, what it does]. */
function say(text, how = '', act = null) {
  const s = $('status');
  s.textContent = text;
  if (act) {
    const b = document.createElement('button');
    b.textContent = act[0];
    b.addEventListener('click', () => {
      say('');
      act[1]();
    });
    s.append(b);
  }
  s.className = how;
  clearTimeout(quiet);
  if (text && !/whole|stay/.test(how))
    quiet = setTimeout(
      () => {
        s.textContent = '';
      },
      how || act ? 7000 : 3600,
    );
}
function coach(done) {
  if (!storage) return; // it could not be told once: it would come back every time
  if (done === ui.hint) {
    ui.hint++;
    write('mcp-pose-ui', ui);
  }
  const c = $('coach'),
    key = COACH[ui.hint];
  c.hidden = !key || !!free || !!part || $('warn').offsetWidth > 1;
  c.textContent = key ? t(key) : '';
  document.body.dataset.coach = ui.hint;
}

// ---- state ----
const save = () => JSON.stringify({ version: 1, size, camera, figures: figs.map(f => f.save()) });
function open(text) {
  const s = readPose(JSON.parse(text));
  if (!s) throw new Error('not a pose');
  size = [...s.size];
  camera = { ...s.camera, target: [...s.camera.target] };
  people(s.figures.length);
  s.figures.forEach((f, i) => figs[i].restore(f));
}
function people(count) {
  while (figs.length > count) discard(figs.pop());
  while (figs.length < count) addFigure();
  who = Math.min(who, count - 1);
}
/** The people of a picture, as `sceneFrom` puts them. */
function openScene(scene) {
  size = [...options.sizes[0]];
  camera = scene.camera;
  people(scene.figs.length);
  scene.figs.forEach((f, i) => {
    figs[i].restore(f.save());
    discard(f);
  });
}
/** The pose is another one: what was said of the one before no longer holds. */
function changed() {
  options.onChange(JSON.parse(now));
  if ($('status').classList.contains('stay')) say('');
}
function addFigure() {
  const f = new Figure(),
    i = figs.length;
  f.mesh.material = new T.MeshPhongMaterial({ color: SKIN[i], shininess: 26, specular: '#2a2a2a' });
  f.mesh.castShadow = true;
  scene.add(f.root);
  figs.push(f);
  return f;
}
function discard(f) {
  scene.remove(f.root);
  for (const o of [f.mesh.geometry, f.mesh.skeleton, f.mesh.material]) o.dispose();
}
/** Something is finished: one step of undo. */
function commit() {
  const s = save();
  if (s !== now) {
    past.push(now);
    if (past.length > 100) past.shift();
    future = [];
    now = s;
    changed();
  }
  refresh(true);
}
function step(back) {
  settle(); // may add a step, and drops what could be redone
  const [from, to] = back ? [past, future] : [future, past];
  if (!from.length) return;
  const a = snapshot();
  to.push(now);
  open(from.pop());
  now = save();
  changed();
  refresh(true);
  glide(a, 300);
  tell(t(back ? 'said.undone' : 'said.redone'));
}

// ---- gliding from one pose or view to the next ----
const calm = matchMedia('(prefers-reduced-motion: reduce)');
let gliding = null,
  eye = null; // eye: the camera on its way
const exact = f => ({
  body: f.body,
  shape: f.shape,
  at: f.at.clone(),
  turn: f.turn,
  q: Object.fromEntries(Object.entries(f.b).map(([n, o]) => [n, o.quaternion.clone()])),
});
function put(f, s) {
  if (s.shape) {
    f.body = s.body;
    f.wear(s.shape);
  }
  f.at.copy(s.at);
  f.turn = s.turn;
  for (const n in s.q) f.b[n].quaternion.copy(s.q[n]);
  f.sync();
}
const snapshot = () => ({ figs: figs.map(exact), cam: structuredClone(viewCamera()), free: !!free });
function glide(a, ms = 420, out = false) {
  // out: it answers at once and settles
  const b = snapshot();
  if (calm.matches || document.hidden) return;
  gliding = { a, b, ms, out, t0: performance.now(), pose: a.figs.length === b.figs.length, swap: a.free !== b.free };
  drift();
}
function drift() {
  const g = gliding;
  if (!g) return;
  const t = (performance.now() - g.t0) / g.ms,
    e = g.out ? 1 - (1 - t) ** 3 : t < 0.5 ? 4 * t * t * t : 1 - (2 - 2 * t) ** 3 / 2;
  if (t >= 1) return land();
  if (g.pose)
    figs.forEach((f, i) => {
      const A = g.a.figs[i],
        B = g.b.figs[i],
        q = {};
      for (const n in B.q) q[n] = A.q[n].clone().slerp(B.q[n], e);
      f.wear(A.shape, B.shape, e);
      put(f, { at: A.at.clone().lerp(B.at, e), turn: A.turn + wrap(B.turn - A.turn) * e, q });
    });
  const A = g.a.cam,
    B = g.b.cam,
    mix = (x, y) => x + (y - x) * e;
  eye = {
    az: A.az + wrap(B.az - A.az) * e,
    el: mix(A.el, B.el),
    dist: mix(A.dist, B.dist),
    target: A.target.map((x, i) => mix(x, B.target[i])),
  };
  draw();
  requestAnimationFrame(drift);
}
/** The glide ends now, where it was going. */
function land() {
  const g = gliding;
  if (!g) return;
  gliding = eye = null;
  if (g.pose) figs.forEach((f, i) => put(f, g.b.figs[i]));
  refresh(true);
}

// ---- drawing ----
const stage = $('stage'),
  canvas = $('view');
const narrow = matchMedia('(max-width: 859px)'),
  sheet = matchMedia('(max-width: 599px)');
const viewCamera = () => eye || free || camera;
let plan = { side: 10, under: 'camtools' },
  covered = 0; // covered: how much a person's card takes from below, where it is a sheet
function layout() {
  const w = stage.clientWidth,
    h = stage.clientHeight,
    top = $('bar').offsetTop + $('bar').offsetHeight + 8,
    low = Math.max(h - $(plan.under).offsetTop, covered) + 10;
  const k = Math.max(0.05, Math.min((w - plan.side * 2) / size[0], (h - top - low) / size[1])),
    fw = size[0] * k,
    fh = size[1] * k;
  return { w, h, fw, fh, top, low, x: (w - fw) / 2, y: top + (h - top - low - fh) / 2 };
}
/** The picture goes between the camera tools and the guide, or above them, and the tools stand in a column
 *  or lie in a row: whichever leaves the picture largest. Tried when the page or the picture changes shape. */
function arrange() {
  guideSize();
  const tools = $('camtools'),
    w = stage.clientWidth,
    h = stage.clientHeight,
    top = $('bar').offsetTop + $('bar').offsetHeight + 8;
  let best = 0;
  for (const [as, between] of [
    ['column', true],
    ['row', false],
    ['row', true],
    ['column', false],
  ]) {
    // the first of equals wins
    tools.dataset.as = as;
    const p = between
      ? { as, side: Math.max(tools.offsetWidth, $('guide').offsetWidth) + 22, under: 'dock' }
      : { as, side: 10, under: 'camtools' };
    const k = Math.min((w - p.side * 2) / size[0], (h - top - (h - $(p.under).offsetTop + 10)) / size[1]);
    if (k > best + 1e-3) {
      best = k;
      plan = p;
    }
  }
  tools.dataset.as = plan.as;
}
let box;
function draw() {
  dirty = false;
  box = layout();
  const { w, h, fw, fh, x, y } = box,
    ratio = Math.min(2, devicePixelRatio),
    c = viewCamera();
  if (canvas.width !== Math.floor(w * ratio) || canvas.height !== Math.floor(h * ratio)) {
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
  }
  aim(lens, c, ...size);
  lens.setViewOffset(fw, fh, -x, -y, w, h);
  for (const id of ['frame', 'picture'])
    Object.assign($(id).style, { left: x + 'px', top: y + 'px', width: fw + 'px', height: fh + 'px' });
  stage.style.setProperty('--low', box.low + 'px');
  stage.dataset.eye = gliding?.swap ? 'moving' : free ? 'free' : 'image';
  sun.position.copy(viewDir({ az: c.az + 38, el: c.el + 32 }));
  rim.position.copy(viewDir({ az: c.az + 155, el: 28 }));
  placeRig();
  placePoints();
  renderer.render(scene, lens);
}
function refresh(done = false) {
  if (!dirty) {
    dirty = true;
    requestAnimationFrame(() => {
      draw();
      drawGuide(done);
    });
  } else if (done) requestAnimationFrame(() => drawGuide(true));
  if (done) panels();
}
let guideAt = 0;
/** The small guide keeps the picture's shape. Its size on the page is set before the page is arranged around it. */
function guideSize() {
  const k = (narrow.matches ? 76 : 148) / Math.max(...size);
  Object.assign($('guide-small').style, {
    width: Math.round(size[0] * k) + 'px',
    height: Math.round(size[1] * k) + 'px',
  });
  return k;
}
function drawGuide(done) {
  if (gliding || (!done && performance.now() - guideAt < 60)) return;
  const c = $('guide-small'),
    small = Math.min(1, guideSize() * Math.min(2, devicePixelRatio));
  let g;
  try {
    g = guide(figs, camera, ...size, kind, Math.min(1, small * 2));
  } catch (e) {
    console.error(e);
    return say(t('guide.failed'), 'error');
  }
  c.width = Math.round(size[0] * small);
  c.height = Math.round(size[1] * small);
  const x = c.getContext('2d');
  x.imageSmoothingQuality = 'high';
  x.drawImage(g, 0, 0, c.width, c.height);
  guideAt = performance.now();
}
const toScreen = p => {
  const q = p.clone().project(lens);
  return [((q.x + 1) / 2) * box.w, ((1 - q.y) / 2) * box.h, q.z];
};
/** How many pixels a metre takes at `p`. */
const scaleAt = p =>
  box.fh /
  (2 * Math.tan((FOV * Math.PI) / 360) * Math.max(0.3, p.clone().sub(lens.position).dot(lens.getWorldDirection(v3()))));
const eyeOf = c => v3(...c.target).addScaledVector(viewDir(c), c.dist);
/** The picture's camera as a thing in the room: seen only when looking around. */
function placeRig() {
  rig.visible = stage.dataset.eye !== 'image';
  if (!rig.visible) return;
  const c = aim(rig.userData.cam, camera, ...size),
    e = c.matrixWorld.elements,
    hh = Math.tan((FOV * Math.PI) / 360) * camera.dist,
    hw = (hh * size[0]) / size[1];
  const o = c.position,
    t = v3(...camera.target),
    r = v3(e[0], e[1], e[2]),
    u = v3(e[4], e[5], e[6]);
  const k = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].map(([a, b]) =>
      t
        .clone()
        .addScaledVector(r, a * hw)
        .addScaledVector(u, b * hh),
    ),
    a = [];
  k.forEach((p, i) => a.push(...o.toArray(), ...p.toArray(), ...p.toArray(), ...k[(i + 1) % 4].toArray()));
  const lines = rig.children[0],
    sheet = rig.children[1];
  lines.geometry.dispose();
  lines.geometry = new T.BufferGeometry();
  lines.geometry.setAttribute('position', new T.Float32BufferAttribute(a, 3));
  sheet.position.copy(t);
  sheet.quaternion.copy(c.quaternion);
  sheet.scale.set(hw * 2, hh * 2, 1);
}

// ---- points ----
const ORDER = [
  'floor',
  'head',
  'torso',
  'hips',
  'hand_r',
  'forearm_r',
  'hand_l',
  'forearm_l',
  'foot_r',
  'shin_r',
  'foot_l',
  'shin_l',
];
const HANDLES = [...ORDER, 'knob', 'lever'];
const points = {},
  spots = {};
const v3 = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
function where(f, n) {
  if (n === 'floor') {
    const p = f.pos('hips'),
      d = viewDir(viewCamera());
    p.y = 0;
    return p.addScaledVector(d.setY(0), 0.3);
  } // before the feet
  if (n === 'head') return f.onHead(0, 0.1, 0.09);
  if (n === 'torso')
    return f.pos('chest').add(v3(0, 0.03, 0.1).multiplyScalar(f.wide.chest).applyQuaternion(f.quat('chest')));
  if (n === 'cam') return eyeOf(camera);
  return f.pos(n);
}
// The body as thick lines: enough to know what hides a point, or what was tapped.
const THICK = [
  ['hips', 'spine', 0.13],
  ['spine', 'neck', 0.12],
  ['neck', 'head', 0.07],
  ['thigh_l', 'shin_l', 0.075],
  ['thigh_r', 'shin_r', 0.075],
  ['shin_l', 'foot_l', 0.05],
  ['shin_r', 'foot_r', 0.05],
  ['upperarm_l', 'forearm_l', 0.045],
  ['upperarm_r', 'forearm_r', 0.045],
  ['forearm_l', 'hand_l', 0.035],
  ['forearm_r', 'hand_r', 0.035],
];
function thick(f) {
  const all = THICK.map(([a, b, r]) => ({ a: f.pos(a), b: f.pos(b), r: r * f.wide[a], ends: [a, b] })),
    h = f.pos('head');
  all.push({ a: h, b: where(f, 'head'), r: 0.1 * f.wide.head, ends: ['head'] });
  return all;
}
function hit(ray, s, extra = 0) {
  // distance along the ray, or nothing
  const on = v3(),
    d = Math.sqrt(ray.distanceSqToSegment(s.a, s.b, on));
  return d < s.r + extra ? on.distanceTo(ray.origin) : 0;
}

// The ring a part turns in, and the stem that tilts it. Both are drawn over the body.
let slid = 50 / DEG; // where the knob waits on the ring
/** The knob waits where it is clear of the other points. */
function placeKnob(ring) {
  const others = [
    ...ORDER.filter(n => !points[n].hidden).map(n => spots[n]),
    ...(gear.lever ? [toScreen(gear.lever.tip)] : []),
  ];
  const room = a => {
    const [x, y] = toScreen(onRing(ring, a));
    return Math.min(48, ...others.map(s => Math.hypot(s[0] - x, s[1] - y)));
  };
  let best = room(slid) + 8; // it moves only for a clear gain
  for (const d of [50, -50, 25, -25, 78, -78]) {
    const r = room(d / DEG);
    if (r > best) {
      best = r;
      slid = d / DEG;
    }
  }
}
function ringOf(f, p) {
  const k = kindOf(p),
    c = v3(),
    n = v3(0, 1, 0);
  let r = 0.38;
  if (p === 'floor') c.copy(f.pos('hips')).setY(0.004);
  else {
    const first = f.b[PARTS[p].bones[0]],
      last = PARTS[p].bones.at(-1);
    if (k === 'foot') n.set(0, 0, 1).applyQuaternion(f.quat(last));
    else
      n.applyQuaternion(f.startAngles(p).each[0].k).applyQuaternion(
        first.parent.getWorldQuaternion(new T.Quaternion()),
      );
    c.copy(f.pos(k === 'torso' ? 'spine' : last));
    if (k === 'foot') c.addScaledVector(n, 0.08 * f.wide[last]);
    else if (k === 'torso') c.addScaledVector(n, 0.1 * f.wide[last]);
    r = Math.max({ head: 0.125, torso: 0.2, hips: 0.21, hand: 0.07, foot: 0.085 }[k] * f.wide[last], 32 / scaleAt(c));
  }
  const to = lens.position.clone().sub(c).normalize(),
    face = n.dot(to),
    u = to.clone().addScaledVector(n, -face);
  if (u.lengthSq() < 0.04) u.setFromMatrixColumn(lens.matrixWorld, 1).addScaledVector(n, -u.dot(n));
  u.normalize();
  return { c, n, r, u, w: n.clone().cross(u), flat: Math.abs(face) < 0.5 };
}
const onRing = (g, a) =>
  g.c
    .clone()
    .addScaledVector(g.u, g.r * Math.cos(a))
    .addScaledVector(g.w, g.r * Math.sin(a));
function leverOf(f, p) {
  const k = kindOf(p),
    o = f.pos(p);
  const d =
    k === 'hand'
      ? f
          .pos((p.endsWith('l') ? 'left' : 'right') + 'handmiddle1')
          .sub(o)
          .normalize()
      : (k === 'foot' ? v3(0, -0.25, 1) : v3(0, 1, 0.3)).normalize().applyQuaternion(f.quat(p));
  return { o, tip: o.clone().addScaledVector(d, Math.max(LEVERS[k][1], 50 / scaleAt(o))) };
}
let gear = {};
function placePoints() {
  const f = figs[who],
    bodies = figs.map(thick),
    k = kindOf(part),
    using = held || nudge;
  gear = {
    ring: part === 'floor' || k in TURNS ? ringOf(f, part) : null,
    lever: LEVERS[k] ? leverOf(f, part) : null,
    floor: ringOf(f, 'floor'),
  };
  for (const n of HANDLES) {
    if (n === 'knob' && gear.ring && !using) placeKnob(gear.ring);
    const el = points[n],
      inUse = el === document.activeElement || held?.n === n;
    const p =
      n === 'knob'
        ? gear.ring && (using?.n === 'knob' ? using.g.at() : onRing(gear.ring, slid))
        : n === 'lever'
          ? gear.lever?.tip
          : where(f, n);
    if (!p) {
      el.hidden = true;
      continue;
    }
    let [x, y, z] = toScreen(p);
    el.hidden = !inUse && (z > 1 || x < 0 || y < 0 || x > box.w || y > box.h);
    if (inUse) {
      x = clamp(x, 14, box.w - 14);
      y = clamp(y, 14, box.h - 14);
    } // the keyboard can bring it back
    spots[n] = [x, y];
    el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
    if (!ORDER.includes(n)) continue;
    const far = p.distanceTo(lens.position),
      ray = new T.Raycaster(lens.position, p.clone().sub(lens.position).normalize()).ray;
    const own = n === 'torso' ? ['spine', 'neck', 'hips'] : [n];
    el.classList.toggle(
      'behind',
      bodies.some((b, i) =>
        b.some(s => {
          if (i === who && s.ends.some(e => own.includes(e))) return false;
          const d = hit(ray, s);
          return d && d < far - s.r;
        }),
      ),
    );
    el.classList.toggle('on', n === part);
    n === part ? el.setAttribute('aria-current', 'true') : el.removeAttribute('aria-current');
  }
  placeDrops();
  drawGear();
  placeCam();
  placePop();
}
function drawGear() {
  const line = pts => pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('');
  const round = (g, pick) => {
    // the ring as runs of short lines; `pick` keeps the near or the far half
    let d = '',
      run = [];
    for (let i = 0; i <= 72; i++) {
      const a = (i / 72) * Math.PI * 2,
        p = onRing(g, a),
        near = Math.cos(a) > -0.05;
      if (pick === undefined || pick === near) run.push(toScreen(p));
      else {
        if (run.length > 1) d += line(run);
        run = [];
      }
    }
    return d + (run.length > 1 ? line(run) : '');
  };
  const { ring, lever, floor: under } = gear,
    own = ring && part !== 'floor';
  $('ring-floor').setAttribute('d', part === 'floor' ? round(under) : '');
  $('ring-front').setAttribute('d', own ? round(ring, true) : '');
  $('ring-back').setAttribute('d', own ? round(ring, false) : '');
  $('stem').setAttribute('d', lever ? line([toScreen(lever.o), toScreen(lever.tip)]) : '');
}
/** Lines from hands and feet down to the floor: they tell depth. */
function placeDrops() {
  const show = free ? Object.keys(LIMBS) : LIMBS[(held || nudge)?.n] ? [(held || nudge).n] : [],
    a = [];
  for (const n of show) {
    const p = figs[who].pos(n),
      s = 0.04;
    if (p.y > 0.12 * figs[who].wide.foot_l)
      a.push(p.x, p.y, p.z, p.x, 0, p.z, p.x - s, 0, p.z, p.x + s, 0, p.z, p.x, 0, p.z - s, p.x, 0, p.z + s);
  }
  drop.geometry.dispose();
  drop.geometry = new T.BufferGeometry();
  drop.visible = a.length > 0;
  if (a.length) drop.geometry.setAttribute('position', new T.Float32BufferAttribute(a, 3));
}
/** The camera's own handle: a label on the picture's corner, or the camera itself when looking around. */
function placeCam() {
  const el = points.cam,
    mode = stage.dataset.eye;
  el.hidden = mode === 'moving';
  let x = box.x + 8,
    y = box.y + 8;
  if (mode === 'free') {
    [x, y] = toScreen(where(null, 'cam'));
    x = clamp(x, 24, box.w - 24);
    y = clamp(y, box.top + 16, box.h - box.low - 16);
  }
  el.className = mode === 'free' ? 'orb' : 'tag';
  el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
}
let pinned = '',
  tallest = 0,
  roomy = 0,
  goal = 0,
  rising = 0;
/** The picture moves up from under a person's sheet, so the change is seen as it is made. */
function cover(h) {
  if (h === goal) return;
  goal = h;
  cancelAnimationFrame(rising);
  if (calm.matches || document.hidden) {
    covered = h;
    return refresh();
  }
  const low = stage.clientHeight - $(plan.under).offsetTop,
    a = Math.max(covered, low),
    b = Math.max(h, low),
    t0 = performance.now();
  const go = now => {
    const t = clamp((now - t0) / 220, 0, 1);
    covered = t < 1 ? a + (b - a) * (1 - (1 - t) ** 3) : h;
    refresh();
    if (t < 1) rising = requestAnimationFrame(go);
  };
  rising = requestAnimationFrame(go);
}
/** What can be done to the chosen part sits beside the body. With no room there, it takes the place of the poses. */
function placePop() {
  const el = $('pop');
  if (held) return;
  if (el.hidden || !spots[part]) {
    document.body.classList.remove('sheeted');
    return cover(0);
  }
  // a change of body does not move the card from under the pointer
  const f = figs[who],
    key =
      part === 'floor' && [who, box.w, box.h, f.at.x, f.at.z, f.turn, !!fitting, JSON.stringify(viewCamera())].join();
  if (key && key === pinned && !el.classList.contains('sheet')) return;
  pinned = key;
  const rolled = el.scrollTop; // measuring the card takes it to its top
  el.classList.remove('sheet');
  el.style.minHeight = el.style.maxHeight = '';
  if (fitting !== 'style') tallest = el.offsetHeight; // the drawing's style takes the same place
  const [x, y] = spots[part],
    w = el.offsetWidth,
    h = Math.max(tallest, el.offsetHeight);
  // how far the bodies and the handles reach to each side
  const xs = figs.flatMap(f =>
    ['head', 'hips', ...Object.keys(LIMBS), ...Object.keys(MIDDLE)].map(n => toScreen(f.pos(n))[0]),
  );
  for (const n of ['knob', 'lever']) if (!points[n].hidden) xs.push(spots[n][0]);
  if (gear.ring) for (const turn of [0.25, 0.75]) xs.push(toScreen(onRing(gear.ring, turn * Math.PI * 2))[0]);
  let a = Math.min(...xs) - 34 - w,
    b = Math.max(...xs) + 34;
  if (!free) {
    // off the picture too, where there is room
    const out = Math.min(a, box.x - 12 - w),
      far = Math.max(b, box.x + box.fw + 12);
    if (out >= 8) a = out;
    if (far + w <= box.w - 8) b = far;
  }
  const sides = [a, b].filter(v => v >= 8 && v + w <= box.w - 8);
  const as = sheet.matches || !sides.length || goal > 0; // the picture has made room for the sheet: that room is not the card's
  el.classList.toggle('sheet', as);
  document.body.classList.toggle('sheeted', as);
  if (as) {
    el.style.transform = '';
    if (fitting === 'style') el.style.minHeight = `${roomy}px`;
    else roomy = el.offsetHeight; // the picture stays still between the two
    stage.style.setProperty('--sheet', el.offsetHeight + 'px');
    return cover(part === 'floor' || kindOf(part) === 'hand' ? el.offsetHeight : 0);
  }
  cover(0);
  const left = sides.length > 1 && b - x < x - a - w ? b : sides[0]; // on the side nearer to the part
  const room = box.h - box.top - 8,
    crowded = h > box.h - box.low - box.top; // a low window: over the poses, and it scrolls
  document.body.classList.toggle('sheeted', crowded);
  el.style.maxHeight = crowded ? `${room}px` : '';
  el.scrollTop = rolled;
  let top = Math.min(y - h / 2, box.h - (crowded ? 8 : box.low) - Math.min(h, room));
  if (!crowded)
    for (const id of ['camtools', 'guide']) {
      const r = $(id).getBoundingClientRect();
      if (left < r.right + 8 && left + w > r.left - 8) top = Math.min(top, r.top - 8 - h);
    } // not over the tools in the corners
  top = Math.max(box.top, top);
  el.style.transform = `translate(${Math.round(left)}px,${Math.round(top)}px)`;
}

// ---- moving a point ----
/** Everything is worked out from the pose at the start, so going there and back changes nothing. */
function grab(n) {
  const f = figs[who],
    before = exact(f),
    cam0 = structuredClone(camera),
    start = ORDER.includes(n) ? where(f, n) : v3(),
    dir = viewDir(viewCamera());
  const right = v3().setFromMatrixColumn(lens.matrixWorld, 0),
    up = v3().setFromMatrixColumn(lens.matrixWorld, 1);
  const legs = ['foot_l', 'foot_r'].map(e => limb(f, e));
  const plant = () => {
    f.sync();
    for (const leg of legs) if (leg.tip.y < 0.14 * f.wide.foot_l) bend(f, leg, leg.tip, true);
  }; // feet on the floor stay there
  const g = {
    right,
    up,
    start,
    undo: () => {
      put(f, before);
      camera = cam0;
    },
  };
  g.on = ray => ray.intersectPlane(new T.Plane().setFromNormalAndCoplanarPoint(dir, g.start), v3());
  if (n === 'cam') return grabCamera(g, cam0);
  if (n === 'knob') return grabRing(g, f, before, plant);
  if (n === 'lever') {
    const { o, tip } = leverOf(f, part),
      own = part !== 'hips' && f.strain(part);
    g.start = tip;
    g.apply = move => {
      put(f, before);
      lean(f, [part], o, tip, move, 85);
      if (own) f.ease(part, own);
      else plant();
      f.sync();
    };
    return g;
  }
  const own = LIMBS[n] ? limb(f, n) : MIDDLE[n] ? limb(f, MIDDLE[n]) : null;
  const stiff = (n === 'head' || n === 'torso') && f.strain(n);
  let angle = 0;
  g.apply = move => {
    put(f, before);
    if (LIMBS[n]) bend(f, own, start.clone().add(move));
    else if (MIDDLE[n]) angle = swing(f, own, start.clone().add(move), angle);
    else if (n === 'head') {
      lean(f, ['neck', 'head'], f.pos('neck'), start, move, 60);
      f.ease(n, stiff);
    } else if (n === 'torso') {
      lean(f, ['spine', 'chest'], f.pos('hips'), start, move, 70);
      f.ease(n, stiff);
    } else if (n === 'hips') {
      f.at.add(move);
      f.sync();
      f.at.y += Math.max(0, Math.min(0.1, start.y) - f.pos('hips').y);
      plant(); // not through the floor
    } else {
      // over the floor: sideways as seen, up and down as depth
      const away = v3(-dir.x, 0, -dir.z);
      if (away.lengthSq() < 1e-4) away.copy(up).setY(0);
      f.at
        .addScaledVector(right.clone().setY(0).normalize(), move.dot(right))
        .addScaledVector(away.normalize(), move.dot(up) / Math.max(0.35, Math.abs(dir.y)));
    }
    f.sync();
  };
  return g;
}
/** Turning a part in its ring. Its angles are read once, here, and the turn is counted from them. */
function grabRing(g, f, before, plant) {
  const ring = ringOf(f, part),
    k = kindOf(part),
    i = k === 'foot' ? 2 : 1,
    side = part.endsWith('_r') ? -1 : 1;
  const SLID = slid,
    from = part === 'floor' ? null : f.startAngles(part),
    most = TURNS[k] || Infinity,
    stiff = part !== 'floor' && part !== 'hips' && f.strain(part);
  let turned = 0,
    last = SLID;
  g.start = onRing(ring, SLID);
  g.right = g.up = ring.w;
  g.unit = (ring.r * 5) / DEG;
  g.big = 3;
  g.at = () => onRing(ringOf(f, part), SLID + turned);
  g.apply = (move, keys) => {
    let a;
    if (keys) a = move.dot(ring.w) / ring.r;
    else if (ring.flat)
      a = move.dot(ring.w) / ring.r; // seen from its edge, the ring turns as far as the pointer slides
    else {
      const p = new T.Raycaster(
        lens.position,
        g.start.clone().add(move).sub(lens.position).normalize(),
      ).ray.intersectPlane(new T.Plane().setFromNormalAndCoplanarPoint(ring.n, ring.c), v3());
      if (!p) return;
      p.sub(ring.c);
      last += wrap((Math.atan2(p.dot(ring.w), p.dot(ring.u)) - last) * DEG) / DEG;
      a = last - SLID;
    }
    put(f, before);
    if (!from) {
      f.turn = wrap(before.turn + a * DEG);
      f.sync();
      turned = a;
      return;
    }
    const v0 = from.sum[i],
      v = clamp(v0 + side * a * DEG, Math.min(-most, v0), Math.max(most, v0)); // a pose may start past the limit, and goes no further
    f.setAngle(part, i, v, from);
    turned = ((v - v0) * side) / DEG;
    if (part === 'hips') plant();
    else f.ease(part, stiff);
    f.sync();
  };
  return g;
}
/** The picture's camera goes round what it looks at. Seen from outside, it follows the pointer over its ball. */
function grabCamera(g, c0) {
  const t = v3(...c0.target),
    el = v => clamp(v, -60, 85);
  g.start = free ? eyeOf(c0) : t;
  g.unit = free ? (c0.dist * 5) / DEG : 5 / 90;
  g.big = 3;
  g.apply = (move, keys) => {
    if (!free) {
      const s = keys ? 1 : -1;
      camera = { ...c0, az: c0.az + s * move.dot(g.right) * 90, el: el(c0.el + s * move.dot(g.up) * 90) };
      return;
    }
    const e = lens.position,
      d = g.start.clone().add(move).sub(e).normalize(),
      oc = e.clone().sub(t),
      b = oc.dot(d),
      disc = b * b - oc.lengthSq() + c0.dist ** 2,
      was = eyeOf(camera);
    const at = s => e.clone().addScaledVector(d, -b + s),
      root = Math.sqrt(Math.max(0, disc)),
      p = at(-root).distanceTo(was) < at(root).distanceTo(was) ? at(-root) : at(root);
    p.sub(t).normalize();
    camera = { ...c0, az: Math.atan2(p.x, p.z) * DEG, el: el(Math.asin(clamp(p.y, -1, 1)) * DEG) };
  };
  return g;
}
function limb(f, end) {
  const a = f.pos(LIMBS[end][0]),
    tip = f.pos(end);
  const pole = f.pole(end),
    foot = end.startsWith('foot');
  return {
    end,
    tip,
    line: tip.clone().sub(a).normalize(),
    pole,
    quat: f.quat(end),
    foot,
    twist: f.twist(end, tip, pole),
    reach: f.within(end, tip),
    strain: f.strain(end),
  };
}
/** The end goes to `target`. The bend keeps its side; a foot keeps its direction, a hand follows the arm. What the hip or
 *  the shoulder does not let is not done, and the limb catches up little by little once it can: it never leaps. A foot
 *  that is `flat` on the floor stays where it is, whatever the hips do. */
let late = false; // a limb is still on its way to the pointer
function bend(f, m, target, flat) {
  const a = f.pos(LIMBS[m.end][0]),
    step = Math.PI / 36,
    line = v3(),
    pole = v3();
  const place = (to, from) => {
    // where the joint between points: as it was at first, or as near to that as the joint lets, going on from the last place
    line.copy(to).sub(a).normalize();
    pole.copy(m.pole).applyQuaternion(new T.Quaternion().setFromUnitVectors(m.line, line));
    const [least, most] = f.twistRange(m.end, to, m.twist),
      over = r => {
        const t = f.twist(m.end, to, pole.clone().applyAxisAngle(line, r));
        return Math.max(least - t, t - most, 0);
      },
      fits = r => over(r) < 0.5;
    const edge = (out, on) => {
      for (let k = 0; k < 6; k++) {
        const half = (out + on) / 2;
        if (fits(half)) on = half;
        else out = half;
      }
      return on;
    };
    if (fits(from)) {
      // back to the first place, as far as the way is free
      const n = Math.ceil(Math.abs(from) / step);
      for (let i = 1; i <= n; i++)
        if (!fits(from * (1 - i / n))) return { r: edge(from * (1 - i / n), from * (1 - (i - 1) / n)), ok: true };
      return { r: 0, ok: true };
    }
    let best = from,
      least2 = over(from);
    for (let i = 1; i <= 36; i++)
      for (const way of [step, -step]) {
        const r = from + i * way,
          o = over(r);
        if (o < 0.5) return { r: edge(r - way, r), ok: true };
        if (o < least2 - 1) {
          least2 = o;
          best = r;
        }
      }
    return { r: best, ok: false };
  };
  const asked = target.clone(); // where the pointer is, before the joint has its say
  if (!flat) {
    target.y = Math.max(target.y, Math.min(m.tip.y, 0.07 * f.wide[m.end])); // not through the floor
    target = f.within(m.end, target, m.reach);
  }
  m.now ||= { to: m.tip.clone(), asked: m.tip.clone(), sure: m.tip.clone(), r: 0 };
  const now = m.now,
    moved = asked.distanceTo(now.asked),
    most = 0.02 + 3 * moved,
    toward = goal => {
      // a step on the way there, round the hip or shoulder and never through it
      const from = now.to.clone().sub(a),
        on = goal.clone().sub(a),
        l0 = from.length(),
        l1 = on.length(),
        angle = from.angleTo(on),
        part = Math.min(1, most / Math.max(goal.distanceTo(now.to), angle * Math.max(0.12, Math.min(l0, l1)), 1e-6));
      if (part === 1) return goal.clone();
      const round = v3().crossVectors(from, on);
      if (round.length() < 1e-6) round.crossVectors(from, m.pole);
      return from
        .setLength(l0 + (l1 - l0) * part)
        .applyAxisAngle(round.normalize(), angle * part)
        .add(a);
    },
    next = toward(target);
  now.asked = asked;
  let got = place(flat ? target : next, now.r),
    to = flat ? target : next;
  if (!flat && !place(target, now.r).ok && !place(now.to, now.r).ok) {
    // caught on the way through a place that is no place to stay: back out of it
    to = toward(now.sure);
  } else if (!flat && !got.ok && !place(target, now.r).ok) {
    // no way to be there: as near as it gets, from where it was
    let good = 0,
      bad = 1;
    for (let k = 0; k < 7; k++) {
      const half = (good + bad) / 2;
      if (place(now.to.clone().lerp(next, half), now.r).ok) good = half;
      else bad = half;
    }
    to = now.to.clone().lerp(next, good);
  }
  got = place(to, now.r);
  if (got.ok) now.sure = to.clone();
  const turn = 0.12 + 6 * moved,
    r = now.r + clamp(got.r - now.r, -turn, turn);
  late ||=
    (to.distanceTo(now.to) > 1e-3 || Math.abs(r - now.r) > 1e-3) &&
    (to.distanceTo(target) > 1e-3 || Math.abs(got.r - r) > 1e-3);
  now.to = to.clone();
  now.r = r;
  f.reach(m.end, to, pole.applyAxisAngle(line, r), m.foot ? m.quat : null);
  if (m.foot) f.ease(m.end, m.strain, flat);
}
/** An elbow or a knee goes round its circle to the place seen nearest to the pointer. */
function swing(f, m, target, last) {
  const a = f.pos(LIMBS[m.end][0]),
    mid = f.pos(LIMBS[m.end][1]),
    centre = a.clone().addScaledVector(m.line, mid.sub(a).dot(m.line));
  const off = f.pos(LIMBS[m.end][1]).distanceTo(centre),
    r = Math.max(off, 0.1),
    to = toScreen(target),
    px = box.fh / 2;
  const [low, high] = f.twistRange(m.end, m.tip, m.twist);
  let best = last,
    least = Infinity;
  for (const way of [1, -1])
    for (let i = way > 0 ? 0 : 1; i <= 36; i++) {
      // each way from where it is, as far as the joint turns
      const t = last + (way * i * Math.PI) / 36,
        pole = m.pole.clone().applyAxisAngle(m.line, t),
        turned = f.twist(m.end, m.tip, pole);
      if (i && (turned < low - 0.5 || turned > high + 0.5)) break;
      const p = toScreen(centre.clone().addScaledVector(pole, r)),
        cost = Math.hypot(p[0] - to[0], p[1] - to[1]) / px + i * 0.0006;
      if (cost < least) {
        least = cost;
        best = t;
      }
    }
  const moved = m.asked ? target.distanceTo(m.asked) : r;
  m.asked = target.clone(); // it catches up little by little, too
  const next = last + clamp(best - last, -0.15 - (3 * moved) / r, 0.15 + (3 * moved) / r);
  late ||= Math.abs(next - best) > 1e-3;
  best = next;
  f.reach(m.end, m.tip, m.pole.clone().applyAxisAngle(m.line, best), m.quat);
  if (m.foot) f.ease(m.end, m.strain);
  if (off < 0.03) say(t(m.foot ? 'said.leg_straight' : 'said.arm_straight'));
  return best;
}
/** The point rides the ball around `pivot`, on the side it started, so pulling it down brings it forward. */
function lean(f, bones, pivot, start, move, most) {
  const e = lens.position,
    r = start.distanceTo(pivot),
    oc = e.clone().sub(pivot),
    far = start.clone().sub(pivot).dot(oc) < 0 ? 1 : -1;
  const d = start.clone().add(move).sub(e).normalize(),
    b = oc.dot(d),
    disc = b * b - oc.lengthSq() + r * r;
  const to = e
    .clone()
    .addScaledVector(d, -b + far * Math.sqrt(Math.max(0, disc)))
    .sub(pivot)
    .normalize();
  const q = new T.Quaternion().setFromUnitVectors(start.clone().sub(pivot).normalize(), to);
  const turn = 2 * Math.acos(Math.min(1, q.w)),
    share = turn > 1e-5 ? Math.min(1, (most * Math.PI) / 180 / turn) / bones.length : 0;
  const some = new T.Quaternion().slerp(q, share);
  for (const n of bones) f.turnBy(n, some);
}
const rayAt = e => {
  const r = stage.getBoundingClientRect(),
    c = new T.Raycaster();
  c.setFromCamera(new T.Vector2(((e.clientX - r.left) / box.w) * 2 - 1, 1 - ((e.clientY - r.top) / box.h) * 2), lens);
  return c.ray;
};
let held = null,
  nudge = null,
  wheeled = 0,
  sizing = null; // sizing: the person as they were when a measure was taken hold of
/** Finish what is open: a glide, a run of arrow keys, a turn of the wheel. */
function settle() {
  land();
  if (wheeled || sizing) {
    clearTimeout(wheeled);
    wheeled = 0;
    sizing = null;
    commit();
  }
  if (nudge) {
    clearTimeout(nudge.timer);
    tell(t('said.moved', { part: points[nudge.n].getAttribute('aria-label') }));
    nudge = null;
    commit();
  }
}
/** Points crowd on small screens: take the one nearest to the finger, first the chosen part's handles and those in sight. */
function nearest(e, n) {
  const r = stage.getBoundingClientRect(),
    far = k =>
      Math.hypot(spots[k][0] - e.clientX + r.left, spots[k][1] - e.clientY + r.top) +
      (points[k].classList.contains('behind') ? 6 : 0) -
      (k === 'knob' || k === 'lever' ? 14 : 0);
  return HANDLES.filter(k => !points[k].hidden).reduce((a, k) => (far(k) < far(a) ? k : a), n);
}
/** A part is held: by its point, or by the body itself. */
function take(n, e, el) {
  e.preventDefault();
  settle();
  if (covered !== goal) {
    cancelAnimationFrame(rising);
    covered = goal;
    draw();
  } // the picture stops under the finger
  points[n].focus({ focusVisible: false });
  if (ORDER.includes(n)) choose(n);
  const g = grab(n),
    from = g.on(rayAt(e));
  if (!from) return;
  held = { n, g, from, id: e.pointerId, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, moved: false };
  $('pop').hidden = true; // the card waits for the release, out of the way of the hand
  try {
    el.setPointerCapture(e.pointerId);
  } catch {
    /* the pointer is already gone */
  }
}
function pull(e) {
  if (held?.id !== e.pointerId) return;
  held.x = e.clientX;
  held.y = e.clientY;
  const p = held.g.on(rayAt(e));
  if (p && (held.moved ||= Math.hypot(held.x - held.x0, held.y - held.y0) > 2)) {
    stage.classList.add('busy');
    held.move = p.sub(held.from);
    catchUp();
  }
}
/** Applies the pointer's move, and goes on in the next frames while a limb is still on its way to it. */
function catchUp() {
  if (!held?.move) return;
  late = false;
  held.g.apply(held.move.clone());
  refresh();
  if (late) {
    cancelAnimationFrame(held.next);
    held.next = requestAnimationFrame(catchUp);
  }
}
/** The same, all at once. */
function arrive(g, move, keys) {
  for (let i = 0; i < 60; i++) {
    late = false;
    g.apply(move.clone(), keys);
    if (!late) break;
  }
}
function release(e) {
  if (held?.id !== e.pointerId) return;
  const { moved, move, g } = held;
  held = null;
  if (waiting) shapesCame();
  stage.classList.remove('busy');
  if (e.type === 'pointercancel') {
    g.undo();
    refresh(true);
  } else if (moved) {
    if (late) {
      arrive(g, move);
      refresh();
    }
    commit();
    coach(0);
  } else refresh(true);
}
function makePoint(own) {
  const el = own === 'cam' ? $('cam') : document.createElement('button');
  el.type = 'button';
  if (own !== 'cam') {
    el.className = 'point' + (MIDDLE[own] ? ' joint' : ' ' + own);
    el.setAttribute('aria-describedby', 'how');
    if (ORDER.includes(own)) {
      el.setAttribute('aria-label', nameOf(own));
      el.title = nameOf(own);
    }
    if (own === 'knob') el.innerHTML = TURN;
  }
  el.addEventListener('pointerdown', e => {
    if (held || fingers.size) return press(e); // a second finger is for the camera
    if (!e.button) take(own === 'cam' ? own : nearest(e, own), e, el);
  });
  el.addEventListener('pointermove', pull);
  el.addEventListener('pointerup', release);
  el.addEventListener('pointercancel', release);
  el.addEventListener('click', e => {
    if (!e.detail && ORDER.includes(own)) choose(own);
  });
  el.addEventListener('blur', settle);
  el.addEventListener('keydown', e => {
    if (own === 'cam' && '+-='.includes(e.key)) {
      e.preventDefault();
      land();
      camera.dist = limitDist(camera.dist * (e.key === '-' ? 1.08 : 0.92));
      refresh();
      clearTimeout(wheeled);
      wheeled = setTimeout(settle, 500);
      return;
    }
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
    if (!d || held) return;
    e.preventDefault();
    if (nudge?.n !== own) {
      settle();
      if (ORDER.includes(own)) choose(own);
      nudge = { n: own, g: grab(own), x: 0, y: 0 };
    }
    const g = nudge.g,
      s = (g.unit || 0.02) * (e.shiftKey ? g.big || 5 : 1);
    const go = () => {
        arrive(g, g.right.clone().multiplyScalar(nudge.x).addScaledVector(g.up, nudge.y), true);
        return save();
      },
      was = save();
    nudge.x += d[0] * s;
    nudge.y += d[1] * s;
    if (go() === was) {
      nudge.x -= d[0] * s;
      nudge.y -= d[1] * s;
    } // at a limit: a press the other way answers at once
    clearTimeout(nudge.timer);
    nudge.timer = setTimeout(settle, 700);
    refresh();
  });
  points[own] = el;
  $('points').append(el);
}
function choose(n, still = '') {
  fitting = still;
  if (n && n !== part) {
    say('');
    tell(`${nameOf(n)}.`);
  }
  part = n;
  refresh();
  panels();
}

// ---- the camera, and looking around ----
const fingers = new Map();
let gesture = null;
const middle = () => {
  const p = [...fingers.values()];
  return {
    x: p.reduce((s, q) => s + q.x, 0) / p.length,
    y: p.reduce((s, q) => s + q.y, 0) / p.length,
    gap: p.length > 1 ? Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) : 0,
  };
};
const limitDist = d => clamp(d, 1, 30);
function begin(e) {
  gesture = {
    ...middle(),
    cam: structuredClone(viewCamera()),
    pan: fingers.size > 1 || e.button === 2 || e.shiftKey,
    far: gesture?.far || fingers.size > 1,
  };
}
/** Dragging the background moves the camera in use: the picture's, or the one that looks around. */
const turnView = c => {
  if (free) free = c;
  else camera = { ...c, az: wrap(c.az) };
  refresh();
};
canvas.addEventListener('contextmenu', e => e.preventDefault());
let first; // the camera before the first finger
function press(e) {
  if (held) {
    // the finger on the body joins the new one: the two move the camera
    const { g, id, x, y } = held;
    g.undo();
    held = null;
    if (waiting) shapesCame();
    part = '';
    stage.classList.remove('busy');
    fingers.set(id, { x, y });
    first = structuredClone(viewCamera());
    try {
      canvas.setPointerCapture(id);
    } catch {
      /* the pointer is already gone */
    }
  } else if (!fingers.size) {
    settle();
    gesture = null;
    first = structuredClone(viewCamera());
    const b = !e.button && !e.shiftKey && bodyAt(e);
    if (b) {
      if (b.i !== who) {
        who = b.i;
        draw();
      }
      return take(b.n, e, canvas);
    }
  }
  try {
    canvas.setPointerCapture(e.pointerId);
  } catch {
    /* the pointer is already gone */
  }
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  begin(e);
}
canvas.addEventListener('pointerdown', press);
canvas.addEventListener('pointermove', pull);
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);
canvas.addEventListener('pointermove', e => {
  if (!fingers.has(e.pointerId)) return;
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  const m = middle(),
    g = gesture,
    dx = m.x - g.x,
    dy = m.y - g.y;
  if (!g.far && Math.hypot(dx, dy) < 5) return;
  g.far = true;
  canvas.classList.add('held');
  const c = structuredClone(g.cam);
  if (g.pan) {
    if (g.gap && m.gap) c.dist = limitDist((g.cam.dist * g.gap) / m.gap);
    const k = (2 * Math.tan((FOV * Math.PI) / 360) * c.dist) / box.fh,
      r = v3().setFromMatrixColumn(lens.matrixWorld, 0),
      u = v3().setFromMatrixColumn(lens.matrixWorld, 1);
    c.target = v3(...g.cam.target)
      .addScaledVector(r, -dx * k)
      .addScaledVector(u, dy * k)
      .toArray();
  } else {
    c.az = g.cam.az - dx * 0.4;
    c.el = clamp(g.cam.el + dy * 0.4, -60, 85);
  }
  turnView(c);
});
const lift = e => {
  if (!fingers.delete(e.pointerId)) return;
  if (fingers.size) return begin(e);
  canvas.classList.remove('held');
  if (e.type === 'pointercancel') turnView(first);
  else if (gesture?.far) {
    if (!free) commit();
    coach(1);
  } else {
    part = '';
    refresh(true);
  } // a tap on nothing lets go of the part
  gesture = null;
};
canvas.addEventListener('pointerup', lift);
canvas.addEventListener('pointercancel', lift);
// In the conversation the wheel goes on scrolling it, until the person works on the mannequin.
let working = false;
stage.addEventListener(
  'pointerdown',
  () => {
    working = true;
  },
  true,
);
document.documentElement.addEventListener('pointerleave', e => {
  if (!held && !fingers.size && e.pointerType === 'mouse') working = false;
});
for (const el of [canvas, $('points')])
  el.addEventListener(
    'wheel',
    e => {
      // the points lie over the scene
      if (!working && document.body.dataset.expanded !== 'true') return;
      e.preventDefault();
      if (held || fingers.size) return;
      land();
      const c = structuredClone(viewCamera());
      c.dist = limitDist(c.dist * Math.exp(e.deltaY * (e.deltaMode ? 0.03 : 0.001)));
      turnView(c);
      if (!free) {
        clearTimeout(wheeled);
        wheeled = setTimeout(settle, 350);
      }
    },
    { passive: false },
  );
/** Whose body is under the pointer, and the part that answers there: an arm answers by its hand, a leg by its foot. */
function bodyAt(e) {
  const ray = rayAt(e);
  let best = Infinity,
    found = null;
  figs.forEach((f, i) =>
    thick(f).forEach(s => {
      const d = hit(ray, s, 0.01),
        [a, b] = s.ends;
      if (d && d < best) {
        best = d;
        found = {
          i,
          n:
            a === 'hips'
              ? 'hips'
              : a === 'spine'
                ? 'torso'
                : a === 'neck' || a === 'head'
                  ? 'head'
                  : (/arm/.test(a) ? 'hand_' : 'foot_') + b.at(-1),
        };
      }
    }),
  );
  return found;
}
/** A first look from the side and above, far enough to see everyone and the camera. */
function around() {
  const pts = figs.flatMap(f => ['head', 'hand_l', 'hand_r', 'foot_l', 'foot_r'].map(n => f.pos(n)));
  pts.push(eyeOf(camera));
  const c = {
    az: camera.az + 42,
    el: clamp(camera.el + 16, 18, 60),
    target: new T.Box3().setFromPoints(pts).getCenter(v3()).toArray(),
    dist: 2,
  };
  const high = 1 - (2.2 * (box.top + (narrow.matches ? 56 : 0))) / box.h,
    low = (2.2 * box.low) / box.h - 1; // clear of the bars
  const fits = () => {
    aim(lens, c, ...size);
    lens.setViewOffset(box.fw, box.fh, -box.x, -box.y, box.w, box.h);
    return pts.every(p => {
      const q = p.clone().project(lens);
      return Math.abs(q.x) < 0.8 && q.y < high && q.y > low;
    });
  };
  while (c.dist < 30 && !fits()) c.dist *= 1.05;
  return c;
}
function lookAround(on) {
  settle();
  const a = snapshot();
  free = on ? around() : null;
  tell(t(on ? 'camera.around_now' : 'said.picture'));
  refresh(true);
  glide(a, 560);
  $(on ? 'back' : 'around').focus({ focusVisible: false });
}

// ---- what is on the page ----
const pressed = (box, key, value) =>
  box.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset[key] === String(value))));
const TURN =
  '<svg viewBox="0 0 24 24"><path d="M5 12a7 7 0 0 1 12-5M19 12a7 7 0 0 1-12 5"/><path d="M17 3v4h-4M7 21v-4h4"/></svg>';
const PERSON =
  '<svg viewBox="0 0 24 24"><circle cx="12" cy="7.5" r="3.5"/><path d="M5 20.5c.6-4 3.3-6 7-6s6.4 2 7 6z"/></svg>';
function panels() {
  if (fitting && (fitting === 'digits') !== (kindOf(part) === 'hand')) fitting = '';
  arrange();
  const f = figs[who],
    k = kindOf(part),
    label = part && low(nameOf(part));
  $('undo').setAttribute('aria-disabled', !past.length && !nudge);
  $('redo').setAttribute('aria-disabled', !future.length); // still focusable
  if ($('people').dataset.n !== String(figs.length)) {
    $('people').dataset.n = figs.length;
    $('people').innerHTML =
      figs
        .map(
          (_, i) =>
            `<button type="button" class="tool person" data-who="${i}" style="--skin:${SKIN[i]}" aria-label="${t('bar.person', { n: i + 1 })}">${PERSON}<span>${t('bar.person', { n: i + 1 })}</span></button>`,
        )
        .join('') +
      (figs.length < 2
        ? `<button type="button" class="tool" id="add" aria-label="${t('bar.add_person')}" title="${t('bar.add_person')}"><svg viewBox="0 0 24 24"><circle cx="10" cy="7.5" r="3.5"/><path d="M3 20.5c.6-4 3.3-6 7-6 1.5 0 2.8.3 3.9 1M18 13v7M14.5 16.5h7"/></svg><span>${t('bar.add')}</span></button>`
        : '');
  }
  pressed($('people'), 'who', who);
  $('around').hidden = !!free;
  $('original').hidden = !!free || !$('picture').hasAttribute('src');
  $('free').hidden = !free;
  pressed(
    $('shape'),
    'shape',
    options.sizes.findIndex(s => String(s) === String(size)),
  );
  pressed($('kinds'), 'kind', kind);
  $('guide-for').textContent = t(`guide.${kind}_about`);
  // beside the chosen part
  $('pop').hidden = !part || !!held || k in LEAST;
  const whole = part === 'floor',
    open = !!fitting;
  if (part) {
    $('pop-name').textContent = part === 'floor' ? t('bar.person', { n: who + 1 }) : nameOf(part);
    $('pop-hint').textContent = t(`hint.${k}`);
    for (const n of ORDER) points[n].setAttribute('aria-describedby', n === part ? 'pop-hint how' : 'how');
    if (!points.knob.contains(document.activeElement) && document.activeElement !== points.lever)
      points[part].after(points.knob, points.lever); // next in the tab order
    $('shapes').hidden = $('fit-digits').hidden = $('both').hidden = k !== 'hand' || open;
    $('digits').hidden = fitting !== 'digits';
    $('straighten').hidden = !(k in TURNS);
    $('mirror').hidden = $('ground').hidden = !whole;
    $('remove').hidden = !whole || figs.length < 2;
    $('pop-acts').hidden = open || (!(k in TURNS) && !whole);
    $('pop-close').hidden = open;
    $('fit-body').hidden = !whole || open;
    $('measures').hidden = fitting !== 'body';
    $('style').hidden = fitting !== 'style';
    $('unfit').hidden = !open;
    if (open)
      $('pop-name').textContent =
        fitting === 'style'
          ? t('body.style')
          : fitting === 'digits'
            ? t('card.fingers_of', { part: label })
            : figs.length > 1
              ? t('body.name_of', { n: who + 1 })
              : t('body.name');
    $('plain-body').hidden = fitting !== 'body' || Object.entries(USUALLY(f.body)).every(([m, v]) => f.body[m] === v);
    if (whole) {
      portrait(f);
      const style = styleOf(f.body);
      pressed($('sex'), 'sex', f.body.sex);
      pressed($('styles'), 'style', style);
      $('style-now').textContent = t(`body.${style || 'adjusted'}`);
      for (const el of $('pop').querySelectorAll('[data-measure]')) {
        el.value = f.body[el.dataset.measure];
        measured(el, f.body);
      }
    }
    if (k === 'hand') {
      const side = part.at(-1);
      pressed(
        $('shapes'),
        'fingers',
        Object.keys(HANDS).find(h => f.isHand(side, h)),
      );
      $('shapes').dataset.side = side;
      for (const el of $('digits').querySelectorAll('input')) closed(el, digitOf(f, side, +el.dataset.digit));
      closeUp();
    }
    const knob = part === 'floor' ? t('handle.turn_person') : k in TURNS ? t('handle.turn', { part: label }) : '',
      lever = LEVERS[k] ? t(LEVERS[k][0], { part: label }) : '';
    for (const [n, t] of [
      ['knob', knob],
      ['lever', lever],
    ]) {
      points[n].setAttribute('aria-label', t);
      points[n].title = t;
    }
  }
  if (!held) warn();
  stage.classList.toggle('chosen', !!part);
  coach();
}
/** A left hand that was held up by showHand, without the arm. */
const handBox = f => new T.Box3().setFromPoints([f.pos('hand_l'), ...f.tips('l')]);
function drawHand(canvas, f, fill, box = handBox(f), near = 0.3) {
  const c = box.getCenter(v3()),
    d = box.getSize(v3()),
    x = canvas.getContext('2d');
  x.clearRect(0, 0, canvas.width, canvas.height);
  x.drawImage(
    guide(
      [f],
      { az: 0, el: 0, dist: Math.max(near, Math.max(d.x, d.y) / fill), target: c.toArray() },
      canvas.width,
      canvas.height,
      'portrait',
    ),
    0,
    0,
  );
}
/** The chosen hand from up close, for its fingers. */
function closeUp() {
  if (fitting !== 'digits' || !ghosts) return;
  const g = ghosts[0],
    s = part.at(-1);
  g.restore(presets.arms.figures[0]);
  g.setBody(figs[who].body);
  g.fingers('l', 'open');
  showHand(g, 0, 28);
  const box = handBox(g); // the open hand's place, so that only the fingers move
  g.takeHand('l', figs[who], s);
  showHand(g, 0, 28);
  g.tone = who;
  drawHand($('close-up'), g, 0.45, box);
  delete g.tone;
  $('close-up').dataset.side = s;
}
/** The person's body, standing, in their colour, and in words. */
let drawn = '';
function portrait(f) {
  const b = f.body,
    style = styleOf(b),
    read = m => MEASURES[m][1](b[m], b);
  $('body-now').textContent = [
    ...(hasShapes()
      ? [
          t(b.sex ? 'body.man' : 'body.woman'),
          read('age'),
          read('height'),
          ...['weight', 'muscle'].filter(m => b[m]).map(m => low(read(m))),
        ]
      : []),
    ...(style === 'realistic' && hasShapes() ? [] : [t(`body.${style || 'adjusted_style'}`)]),
  ]
    .map(t => t.replaceAll(' ', '\u00a0'))
    .join(', ');
  const key = who + JSON.stringify(b);
  if (key === drawn || sizing || !ghosts) return; // while a measure moves, the body itself shows it
  drawn = key;
  const g = ghosts[0],
    c = $('portrait'),
    x = c.getContext('2d');
  g.restore(presets.stand.figures[0]);
  g.resize(b);
  g.tone = who;
  x.clearRect(0, 0, c.width, c.height);
  x.drawImage(guide([g], fit([g], { az: 22, el: 4 }, c.width, c.height, 0.9), c.width, c.height, 'portrait'), 0, 0);
  delete g.tone;
}
function measured(el, body) {
  const m = el.dataset.measure,
    [min, max] = RANGES[m],
    text = MEASURES[m][1](body[m], body),
    at = v => (v - min) / (max - min);
  el.style.setProperty('--at', at(body[m]));
  el.style.setProperty('--one', at(m === 'height' ? USUAL[Math.round(body.sex)] : NORMAL[m]));
  el.setAttribute('aria-valuetext', text);
  el.nextElementSibling.textContent = text;
}
function closed(el, v) {
  const n = Math.round(v * 20) * 5,
    [least, most] = ENDS[el.dataset.digit] || ['finger.straight', 'finger.closed'],
    text = v === null ? '' : n ? (n > 95 ? t(most) : `${n}%`) : t(least);
  if (v === null && el === document.activeElement) $('unfit').focus();
  el.disabled = v === null; // a fist has nothing to spread
  el.value = n;
  el.style.setProperty('--at', n / 100);
  el.setAttribute('aria-valuetext', text);
  el.nextElementSibling.textContent = text;
}
/** The hands, feet and heads that the picture cuts. */
function outside() {
  const cam = aim(new T.PerspectiveCamera(), camera, ...size),
    out = [];
  figs.forEach((f, i) => {
    for (const n of ['head', ...Object.keys(LIMBS)]) {
      const p = n.startsWith('hand')
          ? f.pos((n.endsWith('l') ? 'left' : 'right') + 'handmiddle3')
          : n === 'head'
            ? f.onHead(0, 0.17, 0)
            : where(f, n),
        q = p.project(cam);
      if (Math.abs(q.x) > 1 || Math.abs(q.y) > 1 || q.z > 1)
        out.push(figs.length > 1 ? t('part.of_person', { part: low(nameOf(n)), n: i + 1 }) : low(nameOf(n)));
    }
  });
  return out;
}
/** Someone who grew out of the picture is brought back: the camera steps away, no more than it takes. */
function stepBack() {
  for (let i = 0; i < 60 && outside().length; i++) camera = { ...camera, dist: camera.dist * 1.01 };
}
/** Say when the picture cuts a hand, a foot or a head, and offer to frame everyone again. */
function warn() {
  const out = outside();
  const parts = out.length === 2 ? t('list.and', { a: out[0], b: out[1] }) : out[0],
    text = !out.length
      ? ''
      : out.length > 2
        ? t('camera.outside_many', { n: out.length })
        : t('camera.outside', { parts });
  if ($('warn-text').textContent !== text) $('warn-text').textContent = text;
  $('warn').hidden = !text;
  $('fit').classList.toggle('wanted', !!text);
  $('sheet-fit').hidden = !text; // with little room the buttons alone say it
}
const onPick = (id, key, act) =>
  $(id).addEventListener('click', e => {
    if (held) return;
    const b = e.target.closest(`[data-${key}]`);
    if (b) {
      settle();
      act(b.dataset[key], b, e);
    }
  });
const onPress = (id, act) =>
  $(id).addEventListener('click', () => {
    if (held) return;
    settle();
    act();
  });
/** A change made by a button: one step of undo, and the body glides to it. */
function change(act, ms, out) {
  const a = snapshot();
  act();
  commit();
  glide(a, ms, out);
}
const frameAll = () => {
  camera = fit(figs, camera, ...size);
};

// ---- poses: ready ones, and those kept in this browser ----
let ghosts;
function thumb(canvas, p) {
  ghosts ||= [new Figure(), new Figure()];
  const use = p.figures.map((s, i) => (ghosts[i].restore(s), ghosts[i]));
  const x = canvas.getContext('2d');
  x.clearRect(0, 0, canvas.width, canvas.height);
  x.drawImage(guide(use, fit(use, p.camera, 1, 1, 0.9), canvas.width, canvas.height, 'thumb'), 0, 0);
}
const tile = (key, id, name, extra = '', px = 144) =>
  `<span class="slot"><button type="button" class="tile" data-${key}="${id}"><canvas class="thumb" width="${px}" height="${px}"></canvas>${name}</button>${extra}</span>`;
const MAIN = ['stand', 'arms', 'crouch', 'run', 'sit', 'kneel', 'split', 'lie', 'duo_side', 'duo_hug']; // always at hand
const GROUPS = ['stand', 'move', 'sit', 'floor', 'duo'],
  titled = id => t(`pose.${id}`);
let group = 'stand';
/** The gallery shows one group at a time. Its pictures are drawn a few in each frame, so it opens at once. */
function drawGroup(k) {
  for (const b of $('groups').children) b.setAttribute('aria-pressed', b.dataset.group === k);
  $('every').innerHTML = Object.entries(presets)
    .filter(([, p]) => p.in === k)
    .map(([id, p]) => tile('pose', id, titled(id), '', 288))
    .join('');
  if (group !== k) $('every').scrollTop = 0;
  group = k;
  const left = [...$('every').querySelectorAll('.tile')],
    next = () => {
      if (group !== k || !left[0]?.isConnected) return;
      for (const b of left.splice(0, 3)) thumb(b.firstChild, presets[b.dataset.pose]);
      requestAnimationFrame(next);
    };
  next();
}
function drawPresets() {
  $('presets').innerHTML = MAIN.map(k => tile('pose', k, titled(k))).join('');
  for (const b of $('presets').querySelectorAll('.tile')) thumb(b.firstChild, presets[b.dataset.pose]);
  $('shapes').innerHTML = Object.keys(GESTURES)
    .map(
      k =>
        `<button type="button" class="tile" data-fingers="${k}"><canvas class="thumb" width="192" height="192"></canvas>${t(`hand.${k}`)}</button>`,
    )
    .join('');
  const f = ghosts[0];
  f.restore(presets.arms.figures[0]);
  for (const b of $('shapes').children) {
    const [tilt = 0, back = 0] = GESTURES[b.dataset.fingers];
    f.fingers('l', b.dataset.fingers);
    showHand(f, tilt, back);
    drawHand(b.firstChild, f, 0.4, undefined, 0.38); // a closed hand is not drawn larger than an open one
  }
}
function drawMine() {
  $('mine').innerHTML = mine
    .map((m, i) =>
      tile(
        'mine',
        i,
        plain(m.name),
        `<button type="button" class="drop" data-drop="${i}" aria-label="${plain(t('poses.delete_one', { name: m.name }))}" title="${t('poses.delete')}"><svg viewBox="0 0 24 24"><path d="m7 7 10 10M17 7 7 17"/></svg></button>`,
      ),
    )
    .join('');
  for (const b of $('mine').querySelectorAll('.tile')) thumb(b.firstChild, mine[b.dataset.mine].pose);
}
/** With two people, a pose for one goes to the chosen person; a pose for two replaces the scene. A ready pose keeps the picture's shape. */
function usePose(p, name, ready) {
  const had = figs.length;
  if (had > 1 && p.figures.length === 1) {
    return change(() => {
      const f = figs[who],
        { x, z } = f.at,
        { turn, body } = f;
      f.restore(p.figures[0]);
      f.resize(body);
      f.at.x = x;
      f.at.z = z;
      f.turn = turn;
      f.sync();
      part = '';
      tell(t('said.opened_for', { name, n: who + 1 }));
    });
  }
  const was = size,
    bodies = figs.map(f => f.body);
  change(() => {
    open(JSON.stringify(p));
    if (ready) {
      // it brings a pose, not a body
      figs.forEach((f, i) => {
        if (bodies[i]) f.resize(bodies[i]);
      });
      if (String(was) !== String(size) || figs.some(f => f.save().body)) {
        size = was;
        frameAll();
      }
    } else if (String(was) !== String(size) && !options.sizes.some(o => String(o) === String(size))) {
      size = was;
      frameAll();
    } // kept from a picture of another shape
    who = 0;
    part = '';
    free = null;
    tell(t('said.opened', { name }));
  }, 520);
}
let kind; // the guide in sight
function showGuide() {
  const [w, h] = size;
  $('big-picture').src = guide(figs, camera, w, h, kind).toDataURL();
  $('big-picture').alt = t('guide.size', { kind: t(`guide.${kind}`), w, h });
}
function wire() {
  makePoint('cam');
  HANDLES.forEach(makePoint);
  $('shape').hidden = options.sizes.length < 2;
  $('shape').innerHTML = options.sizes
    .map(([w, h], i) => {
      const name = t('camera.size', {
          shape: t(w === h ? 'camera.square' : w < h ? 'camera.portrait' : 'camera.landscape'),
          w,
          h,
        }),
        k = 18 / Math.max(w, h);
      return `<button type="button" class="tool" data-shape="${i}" aria-label="${name}" title="${name}"><svg viewBox="0 0 24 24"><rect x="${12 - (w * k) / 2}" y="${12 - (h * k) / 2}" width="${w * k}" height="${h * k}" rx="2"/></svg></button>`;
    })
    .join('');
  const line = m =>
    `<label><span>${t(`body.${m}`)}</span><input type="range" data-measure="${m}" min="${RANGES[m][0]}" max="${RANGES[m][1]}" step="${MEASURES[m][0]}"><output aria-hidden="true"></output></label>`;
  $('sex').insertAdjacentHTML(
    'afterend',
    Object.keys(MEASURES)
      .filter(m => !DRAWN.includes(m))
      .map(line)
      .join(''),
  );
  $('styles').insertAdjacentHTML('afterend', DRAWN.map(line).join(''));
  $('digits').insertAdjacentHTML(
    'beforeend',
    DIGITS.map(
      (name, i) =>
        `<label><span>${t(`finger.${name}`)}</span><input type="range" data-digit="${i}"${i === APART ? ` aria-label="${t('finger.space_label')}"` : ''} min="0" max="100" step="5"><output aria-hidden="true"></output></label>`,
    ).join(''),
  );
  $('kinds').hidden = options.guides.length < 2;
  $('kinds').innerHTML = options.guides
    .map(k => `<button type="button" data-kind="${k}">${t(`guide.${k}`)}</button>`)
    .join('');
  onPick('people', 'who', (i, b, e) => {
    who = +i;
    choose('floor', fitting);
    refresh(true);
    b.focus();
    if (!e.detail) $(fitting ? 'unfit' : 'fit-body').focus();
  }); // measuring goes on with the other person
  $('people').addEventListener('click', e => {
    if (!e.target.closest('#add')) return;
    settle();
    change(() => {
      const f = addFigure(),
        r = viewDir({ az: camera.az + 90, el: 0 }),
        p = figs[0].at;
      f.restore(presets.stand.figures[0]);
      f.at.add(v3(p.x, 0, p.z)).addScaledVector(r, 0.45 + 0.45 * figs[0].wide.chest);
      f.sync();
      who = 1;
      part = 'floor';
      fitting = '';
      frameAll();
    });
    $('people').children[1].focus();
  });
  onPick('shapes', 'fingers', h => change(() => figs[who].fingers(part.at(-1), h), 220));
  onPress('both', () => {
    change(() => figs[who].copyHand(part.at(-1)), 220);
    tell(t('said.same_hands'));
  });
  const reshape = (body, text) => {
    change(
      () => {
        const all = !outside().length;
        figs[who].resize({ ...figs[who].body, ...body });
        if (all) stepBack();
      },
      320,
      true,
    );
    tell(text);
  };
  onPick('sex', 'sex', (s, b) => {
    const { sex, height } = figs[who].body;
    if (+s !== sex) reshape({ sex: +s, ...(height === USUAL[sex] && { height: USUAL[s] }) }, `${b.textContent}.`);
  });
  onPick('styles', 'style', (s, b) => reshape(STYLES[s], `${b.textContent}.`));
  onPress('plain-body', () => {
    reshape(USUALLY(figs[who].body), '');
    const made = now;
    $('sex').querySelector('[aria-pressed=true]').focus();
    say(t('body.plain_back'), '', [
      t('bar.undo'),
      () => {
        if (now === made) step(true);
      },
    ]);
  });
  const measuring = (on, to) => {
    fitting = on;
    $('pop').scrollTop = 0;
    panels();
    refresh();
    $(to).focus();
  };
  const back = () => {
    $('pop').dataset.way = 'back';
    return fitting === 'style' && hasShapes()
      ? measuring('body', 'fit-style')
      : measuring('', fitting === 'digits' ? 'fit-digits' : 'fit-body');
  };
  for (const [id, to] of [
    ['fit-body', 'body'],
    ['fit-style', 'style'],
    ['fit-digits', 'digits'],
  ])
    $(id).addEventListener('click', e => {
      // the second click of a double click was for the row before
      if (held || e.detail > 1) return;
      settle();
      delete $('pop').dataset.way;
      measuring(to === 'body' && !hasShapes() ? 'style' : to, 'unfit'); // with no shapes, only the drawing's proportions change
    });
  onPress('unfit', back);
  let pressing = false; // a measure is held: it is one change until it is let go
  const later = () => {
    clearTimeout(wheeled);
    wheeled = pressing ? 0 : setTimeout(settle, 450);
  }; // a run of arrow keys is one step
  $('pop').addEventListener('pointerdown', e => {
    pressing = e.target.type === 'range';
  });
  for (const end of ['pointerup', 'pointercancel'])
    addEventListener(end, () => {
      if (pressing) {
        pressing = false;
        if (sizing) later();
      }
    });
  $('pop').addEventListener('input', e => {
    const f = figs[who],
      { measure, digit } = e.target.dataset,
      m = measure || digit,
      value = +e.target.value; // read first: settling writes the measures again
    if (!m) return;
    if (sizing?.m !== m) {
      settle();
      say('');
      sizing = {
        ...exact(f),
        m,
        camera,
        all: !outside().length,
        from: digit && Math.round(digitOf(f, part.at(-1), +digit) * 20) * 5,
      };
      e.target.value = value;
    }
    put(f, sizing);
    if (digit) {
      const s = part.at(-1);
      if (value !== sizing.from) +digit === APART ? f.setSpread(s, value / 100) : f.setCurl(s, +digit, value / 100);
      closed(e.target, value / 100);
      if (+digit !== APART) closed($('digits').querySelector(`[data-digit="${APART}"]`), f.spread(s));
      closeUp();
      refresh();
      return later();
    }
    f.resize({ ...f.body, [m]: value });
    camera = sizing.camera;
    if (sizing.all) stepBack();
    measured(e.target, f.body);
    refresh();
    later();
  });
  onPick('shape', 'shape', s =>
    change(() => {
      size = [...options.sizes[s]];
      frameAll();
    }),
  );
  onPick('kinds', 'kind', k => {
    kind = ui.kind = k;
    write('mcp-pose-ui', ui);
    showGuide();
    refresh(true);
  });
  onPick('presets', 'pose', k => usePose({ version: 1, ...presets[k] }, titled(k), true));
  $('groups').innerHTML = GROUPS.map(k => `<button type="button" data-group="${k}">${t(`group.${k}`)}</button>`).join(
    '',
  );
  onPress('all', () => {
    if (!$('every').firstChild) drawGroup(group);
    $('gallery').showModal();
  });
  onPick('groups', 'group', drawGroup);
  onPick('every', 'pose', k => {
    $('gallery').close();
    usePose({ version: 1, ...presets[k] }, titled(k), true);
  });
  onPick('mine', 'mine', i => usePose(mine[i].pose, mine[i].name));
  onPick('mine', 'drop', i => {
    const [m] = mine.splice(i, 1);
    write(KEPT, mine);
    drawMine();
    say(t('poses.deleted', { name: m.name }), '', [
      t('bar.undo'),
      () => {
        mine.splice(+i, 0, m);
        write(KEPT, mine);
        drawMine();
        $('keep').focus();
      },
    ]);
    ($('mine').querySelector('.tile') || $('keep')).focus();
  });
  onPress('keep', () => {
    if (mine.length >= KEPT_MOST) return say(t('poses.kept_full'), 'error');
    const name = t('poses.nth', { n: Math.max(0, ...mine.map(m => +m.name.replace(/\D/g, '') || 0)) + 1 });
    mine.unshift({ name, pose: JSON.parse(now) });
    if (!write(KEPT, mine)) {
      mine.shift();
      return say(t('poses.not_kept'), 'error');
    }
    drawMine();
    $('mine').firstChild.classList.add('fresh');
    $('dock').scrollTo({ left: 0, behavior: calm.matches ? 'auto' : 'smooth' });
    say(t('poses.was_kept', { name }));
  });
  onPress('straighten', () => {
    change(() => figs[who].straighten(part), 300);
    tell(t('said.straight', { part: nameOf(part) }));
  });
  onPress('mirror', () => {
    change(() => figs[who].mirror());
    tell(t('said.mirrored'));
  });
  onPress('ground', () => {
    change(() => figs[who].ground(), 300);
    tell(t('said.grounded'));
  });
  onPress('fit', () => {
    change(frameAll);
    tell(t('said.framed'));
  });
  for (const id of ['warn-fit', 'sheet-fit'])
    onPress(id, () => {
      change(frameAll);
      (document.body.classList.contains('sheeted')
        ? $('unfit').hidden
          ? $('pop-close')
          : $('unfit')
        : $('fit')
      ).focus();
    });
  onPress('remove', () => {
    change(() => {
      discard(...figs.splice(who, 1));
      figs[0].mesh.material.color.set(SKIN[0]);
      who = 0;
      part = '';
      frameAll();
    });
    $('people').children[0].focus();
    tell(t('said.removed'));
  });
  const letGo = () => {
    const was =
      part === 'floor' && $('pop').contains(document.activeElement) ? $('people').children[who] : points[part];
    choose('');
    was?.focus();
  };
  onPress('pop-close', letGo);
  onPress('around', () => lookAround(true));
  onPress('back', () => lookAround(false));
  $('back').addEventListener('keydown', e => {
    const d = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, 5], ArrowDown: [0, -5] }[e.key];
    if (d && free) {
      e.preventDefault();
      land();
      free.az += d[0];
      free.el = clamp(free.el + d[1], -60, 85);
      refresh();
    }
  });
  onPress('use-view', () => {
    change(() => {
      camera = { ...camera, az: wrap(free.az), el: free.el };
      free = null;
      frameAll();
    }, 560);
    $('around').focus();
    say(t('said.angle'));
  });
  onPress('undo', () => step(true));
  onPress('redo', () => step(false));
  onPress('use', use);
  onPress('expand', () => options.onExpand());
  onPress('original', () => {
    const on = $('original').getAttribute('aria-pressed') !== 'true';
    $('original').setAttribute('aria-pressed', on);
    $('picture').classList.toggle('off', !on);
  });
  onPress('guide', () => {
    showGuide();
    $('big').showModal();
  });
  for (const [b, d] of [
    ['close-gallery', 'gallery'],
    ['close-big', 'big'],
  ])
    onPress(b, () => $(d).close());
  for (const d of document.querySelectorAll('dialog')) {
    // a press and a release outside close it
    const outside = e => {
      const r = d.getBoundingClientRect();
      return e.target === d && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom);
    };
    let out = false;
    d.addEventListener('pointerdown', e => {
      out = outside(e);
    });
    d.addEventListener('click', e => {
      if (out && outside(e)) d.close();
    });
  }
  addEventListener('keydown', e => {
    if (held || document.querySelector('dialog[open]')) return;
    if (e.key === 'Escape' && part) {
      settle();
      return fitting ? back() : letGo();
    }
    if (e.key === 'Escape' && free) return lookAround(false);
    if (e.key === 'Escape' && document.body.dataset.expanded === 'true') return options.onExpand();
    if (!(e.ctrlKey || e.metaKey)) return;
    const k = e.key.toLowerCase();
    if (k === 'z') {
      e.preventDefault();
      step(!e.shiftKey);
    } else if (k === 'y') {
      e.preventDefault();
      step(false);
    }
  });
  $('dock').addEventListener(
    'wheel',
    e => {
      if (e.deltaX || (!working && document.body.dataset.expanded !== 'true')) return;
      const was = $('dock').scrollLeft;
      $('dock').scrollLeft += e.deltaY;
      if ($('dock').scrollLeft !== was) e.preventDefault(); // at its end, the conversation scrolls
    },
    { passive: false },
  );
  new ResizeObserver(() => {
    cancelAnimationFrame(rising);
    covered = goal = 0;
    refresh(true);
  }).observe(stage);
  sheet.addEventListener('change', () => refresh(true));
}

/** The room's colours follow the page's: read again when the theme changes. */
function tint() {
  const css = getComputedStyle(stage),
    dark = css.getPropertyValue('--room').trim() === 'dark';
  floor.material.uniforms.ink.value.set(dark ? '#aeb2bd' : '#5b5e66');
  floor.material.uniforms.a.value = dark ? 0.34 : 0.4;
  refresh();
}
const SLOW = 60_000; // milliseconds until the button is given back, though the chat program has not answered
/** Hands the pose and its guides over, and says how it went. */
let using = false;
async function use() {
  if (using) return;
  using = true;
  const button = $('use'),
    label = button.querySelector('span'),
    was = label.innerHTML;
  button.style.minWidth = `${button.offsetWidth}px`;
  button.setAttribute('aria-busy', 'true');
  button.setAttribute('aria-label', t('save.saving'));
  label.textContent = t('save.saving');
  let given = false;
  const giveBack = () => {
    if (given) return;
    given = true;
    label.innerHTML = was;
    button.style.minWidth = '';
    button.removeAttribute('aria-busy');
    button.setAttribute('aria-label', t('bar.use_pose'));
    using = false;
  };
  say('');
  await new Promise(done => setTimeout(done, 30)); // the button is drawn before the guides take the page
  const slow = setTimeout(() => {
    giveBack();
    say(t('save.slow'), 'stay');
  }, SLOW);
  try {
    const said = await options.onUse({ pose: JSON.parse(now), guides: drawGuides() });
    clearTimeout(slow);
    giveBack();
    say(said || t('save.done'), 'stay'); // the chat program may ask the person before it writes for them
    if (await options.onSaved()) say(said || t('save.sent'), 'long');
    else say(said || t('save.saved'), 'stay');
  } catch (e) {
    console.error(e);
    say(e.message, 'error stay');
  }
  clearTimeout(slow);
  giveBack();
}
function drawGuides() {
  try {
    return Object.fromEntries(
      options.guides.map(name => {
        const [, data] = guide(figs, camera, ...size, name)
          .toDataURL('image/png')
          .split(',');
        return [name, { mimeType: 'image/png', data }];
      }),
    );
  } catch (cause) {
    throw new Error(t('guide.failed'), { cause });
  } finally {
    refresh();
  }
}

/** Draws the room. Answers whether this browser could. */
function build() {
  try {
    renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true });
  } catch {
    say(t('page.no_webgl'), 'whole error');
    return false;
  }
  canvas.addEventListener('webglcontextlost', e => {
    e.preventDefault();
    say(t('page.webgl_lost'), 'whole error');
  });
  canvas.addEventListener('webglcontextrestored', () => {
    say('');
    refresh(true);
  });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  scene = new T.Scene();
  lens = new T.PerspectiveCamera();
  scene.add(new T.HemisphereLight('#fff8f0', '#6c7080', 1.5));
  sun = new T.DirectionalLight('#fff4e6', 2.1);
  scene.add(sun);
  rim = new T.DirectionalLight('#cfe0ff', 1.3);
  scene.add(rim);
  const above = new T.DirectionalLight('#ffffff', 0.3);
  above.position.set(0.4, 6, 0.6);
  above.castShadow = true;
  above.shadow.mapSize.set(1024, 1024);
  above.shadow.radius = 3;
  Object.assign(above.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3, near: 0.5, far: 8 });
  scene.add(above);
  const ground = new T.Mesh(new T.PlaneGeometry(12, 12), new T.ShadowMaterial({ opacity: 0.34 }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);
  // a floor of squares that fades with distance
  floor = new T.Mesh(
    new T.PlaneGeometry(9, 9),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { ink: { value: new T.Color() }, a: { value: 0.3 } },
      vertexShader:
        'varying vec2 p;void main(){p=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader:
        'varying vec2 p;uniform vec3 ink;uniform float a;float grid(float s){vec2 q=p/s;vec2 g=abs(fract(q-.5)-.5)/fwidth(q);return 1.-min(min(g.x,g.y),1.);}void main(){float r=length(p);gl_FragColor=vec4(ink,a*smoothstep(4.2,.8,r)*(grid(.5)+.35*grid(.1)*smoothstep(2.4,.6,r)));}',
    }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.002;
  scene.add(floor);
  drop = new T.LineSegments(new T.BufferGeometry(), new T.LineBasicMaterial({ color: '#e08a00' }));
  drop.frustumCulled = false;
  scene.add(drop);
  rig = new T.Group();
  rig.userData.cam = new T.PerspectiveCamera();
  rig.add(new T.LineSegments(new T.BufferGeometry(), new T.LineBasicMaterial({ color: '#ffb224' })));
  rig.add(
    new T.Mesh(
      new T.PlaneGeometry(1, 1),
      new T.MeshBasicMaterial({
        color: '#ffb224',
        transparent: true,
        opacity: 0.1,
        side: T.DoubleSide,
        depthWrite: false,
      }),
    ),
  );
  rig.children[0].frustumCulled = false;
  scene.add(rig);
  return true;
}

/**
 * Opens the editor. `given` has the config's `sizes`, `guides` and `bodyNote`, and
 * - `pose` or `points`: what to open with; without them, a person standing
 * - `onChange(pose)`: the pose is another one
 * - `onUse(saved)`: hands the pose and its guides over, and answers with what the server says of it, if anything
 * - `onSaved()`: tells the chat that it is saved. False when the person has to
 * - `onExpand()`: the person asked for the whole window, or for the conversation back
 */
export function openEditor(given) {
  options = given;
  kind = options.guides.includes(ui.kind) ? ui.kind : options.guides[0];
  if (!build()) return false;
  wire();
  if (options.pose) open(JSON.stringify(options.pose));
  else if (options.points) openScene(sceneFrom(options.points, ...options.sizes[0]));
  else {
    open(JSON.stringify({ version: 1, ...presets.stand }));
    if (String(size) !== String(options.sizes[0])) {
      size = [...options.sizes[0]];
      frameAll();
    }
  }
  now = save();
  say('');
  tint();
  refresh(true);
  matchMedia('(prefers-color-scheme: light)').addEventListener('change', tint);
  new MutationObserver(tint).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  $('keep').hidden = !storage;
  $('body-note').textContent = options.bodyNote || '';
  $('body-note').hidden = !options.bodyNote;
  document.querySelectorAll('[inert]').forEach(el => {
    el.inert = false;
  });
  setTimeout(() => {
    drawPresets();
    drawMine();
    panels();
  });
  return true;
}
let waiting = false;
/** The body shapes are here: everyone takes the body they were saved with. */
export function shapesCame() {
  waiting = !!held; // what is held goes back to how it was taken: the shapes come once it is let go
  if (waiting) return;
  settle();
  for (const f of [...figs, ...(ghosts || [])]) {
    f.setBody(f.body);
    f.sync();
  }
  drawn = '';
  refresh(true);
}
/** Something the person should know before they use the pose. */
export const notice = text => say(text, 'error stay');
/** The picture that the pose came from, shown faintly behind the mannequin. */
export function showOriginal({ mimeType, data }) {
  $('picture').src = `data:${mimeType};base64,${data}`;
  $('picture').hidden = false;
  refresh(true);
}
/** The page fills the window, or is one more message of the conversation. */
export function setExpanded(can, on) {
  $('window').hidden = !can;
  document.body.dataset.expanded = on;
  const name = t(on ? 'bar.shrink' : 'bar.expand');
  $('expand').setAttribute('aria-label', name);
  $('expand').title = name;
}
