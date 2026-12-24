// The mannequin: loading, bodies and posing (two-bone IK). No page code here.
import * as T from './three.js';
import plain from '../data/face.json'; // the points of the face, which is kept smooth on every body

const RAD = Math.PI / 180;
const v3 = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
export const LIMBS = {
  hand_l: ['upperarm_l', 'forearm_l', 'hand_l'],
  hand_r: ['upperarm_r', 'forearm_r', 'hand_r'],
  foot_l: ['thigh_l', 'shin_l', 'foot_l'],
  foot_r: ['thigh_r', 'shin_r', 'foot_r'],
};
export const MIDDLE = { forearm_l: 'hand_l', forearm_r: 'hand_r', shin_l: 'foot_l', shin_r: 'foot_r' };
export const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'];
export const sideName = s => (s === 'l' ? 'left' : 'right');

let base, skinOf, fine, shapes;
const rest = {},
  bones = [];
/** Loads the mannequin from its GLB file. */
export async function load(glb) {
  base = (await new T.GLTFLoader().parseAsync(glb, '')).scene;
  base.updateMatrixWorld(true);
  base.traverse(o => {
    if (o.isBone) {
      bones.push(o.name);
      rest[o.name] = o.getWorldPosition(v3());
    }
    if (o.isSkinnedMesh) skinOf = o;
  });
  fine = refine(skinOf.geometry);
}

/** Takes the body shapes. Until they are here every person has the mannequin's own body, whatever their measures. */
export function useShapes(all) {
  shapes = all;
  made.clear();
}
export const hasShapes = () => !!shapes;

// ---- a finer skin ----
// The mesh has large triangles on the limbs, the trunk and the skull, and their corners show in the outline. Each
// long edge gets a point in the middle, set on the curve that the normals at its ends ask for (as in PN triangles).
// Bodies are shaped on the mesh as it came; what is drawn is this one.
const LONG = [0.015, 0.0095]; // metres, one for each round
function refine(g) {
  const a = g.attributes,
    count = a.position.count,
    near = a.skinIndex.array,
    much = a.skinWeight.array,
    halves = [],
    joints = [...near],
    weights = [...much];
  let faces = [...g.index.array],
    skin = a.position.array,
    normals = a.normal.array;
  for (const long of LONG) {
    const middle = new Map(),
      next = [];
    const half = (p, q) => {
      const key = p < q ? p * 1e6 + q : q * 1e6 + p;
      if (!middle.has(key))
        middle.set(
          key,
          Math.hypot(skin[p * 3] - skin[q * 3], skin[p * 3 + 1] - skin[q * 3 + 1], skin[p * 3 + 2] - skin[q * 3 + 2]) >
            long
            ? count + halves.push(p, q) / 2 - 1
            : -1,
        );
      return middle.get(key);
    };
    for (let i = 0; i < faces.length; i += 3) {
      let [p, q, r] = faces.slice(i, i + 3),
        [u, v, w] = [half(p, q), half(q, r), half(r, p)];
      const cut = (u >= 0) + (v >= 0) + (w >= 0);
      if (!cut) {
        next.push(p, q, r);
        continue;
      }
      if (cut === 3) {
        next.push(p, u, w, u, q, v, w, v, r, u, v, w);
        continue;
      }
      while (cut === 1 ? u < 0 : w >= 0) [p, q, r, u, v, w] = [q, r, p, v, w, u]; // turned so that the cut edges come first
      if (cut === 1) next.push(p, u, r, u, q, r);
      else next.push(u, q, v, p, u, v, p, v, r);
    }
    faces = next;
    ({ skin, normals } = bend(a.position.array, a.normal.array, halves));
  }
  for (let h = 0; h < halves.length; h += 2) {
    // a new point goes with the bones of both its ends, the four that hold it most
    const all = new Map();
    for (const v of [halves[h], halves[h + 1]])
      for (let k = 0; k < 4; k++) all.set(joints[v * 4 + k], (all.get(joints[v * 4 + k]) || 0) + weights[v * 4 + k]);
    const top = [...all].sort((x, y) => y[1] - x[1]).slice(0, 4),
      sum = top.reduce((t, x) => t + x[1], 0);
    for (let k = 0; k < 4; k++) {
      joints.push(top[k]?.[0] ?? 0);
      weights.push((top[k]?.[1] ?? 0) / sum);
    }
  }
  const out = g.clone(),
    Attribute = a.position.constructor;
  for (const [name, list, kind, n] of [
    ['position', skin, Float32Array, 3],
    ['normal', normals, Float32Array, 3],
    ['skinIndex', joints, near.constructor, 4],
    ['skinWeight', weights, Float32Array, 4],
  ])
    out.setAttribute(name, new Attribute(new kind(list), n));
  out.setIndex(new Attribute(new Uint32Array(faces), 1));
  return { geometry: out, halves: Uint32Array.from(halves) };
}
/** A skin with its middle points added. */
function bend(from, across, halves) {
  const skin = new Float32Array(from.length + (halves.length / 2) * 3),
    normals = new Float32Array(skin.length);
  skin.set(from);
  normals.set(across);
  for (let h = 0, i = from.length; h < halves.length; h += 2, i += 3) {
    const p = halves[h] * 3,
      q = halves[h + 1] * 3;
    let up = 0,
      down = 0,
      l = 0;
    for (let k = 0; k < 3; k++) {
      const d = skin[q + k] - skin[p + k];
      up += d * normals[p + k];
      down -= d * normals[q + k];
    }
    for (let k = 0; k < 3; k++) {
      skin[i + k] = (skin[p + k] + skin[q + k]) / 2 - (up * normals[p + k] + down * normals[q + k]) / 8;
      normals[i + k] = normals[p + k] + normals[q + k];
      l += normals[i + k] ** 2;
    }
    l = Math.sqrt(l) || 1;
    for (let k = 0; k < 3; k++) normals[i + k] /= l;
  }
  return { skin, normals };
}

// ---- bodies ----
// Who the person is (sex 0 woman, 1 man; age; height in cm; weight and muscle from -1 to 1), then the drawing's
// proportions, each a multiple of the person's own.
export const RANGES = {
  sex: [0, 1],
  age: [20, 90],
  height: [145, 200],
  weight: [-1, 1],
  muscle: [-1, 1],
  head: [0.8, 2],
  torso: [0.5, 1.2],
  arms: [0.5, 1.3],
  legs: [0.5, 1.3],
  shoulders: [0.7, 1.5],
};
export const NORMAL = Object.freeze({
  sex: 0,
  age: 20,
  height: 165,
  weight: 0,
  muscle: 0,
  head: 1,
  torso: 1,
  arms: 1,
  legs: 1,
  shoulders: 1,
});
export const USUAL = [165, 175]; // the height a woman and a man start with
/** Any saved body made whole: what is missing or senseless is as in the mannequin. */
export function cleanBody(b) {
  return Object.fromEntries(
    Object.entries(RANGES).map(([k, [min, max]]) => [
      k,
      Number.isFinite(b?.[k]) ? Math.min(max, Math.max(min, b[k])) : NORMAL[k],
    ]),
  );
}

const NATURAL = [165, 180],
  TALL = 1.75; // how tall the shapes are, woman and man, and the mannequin's own height in the scene
const bytes = (text, Kind) => new Kind(Uint8Array.from(atob(text), c => c.charCodeAt(0)).buffer);
let packed;
/** The mannequin with the person's sex, age, height, weight and muscle: skin, normals and joints at rest. The limbs
 *  keep their directions in every shape, so a pose means the same on all of them. */
function person(b) {
  const g = skinOf.geometry.attributes,
    own = { skin: g.position.array, normals: g.normal.array, joints: rest };
  if (!shapes || ['sex', 'age', 'height', 'weight', 'muscle'].every(k => b[k] === NORMAL[k])) return own;
  packed ||= {
    half: bytes(shapes.half, Uint16Array),
    pair: bytes(shapes.pair, Uint16Array),
    skin: bytes(shapes.skin, Int16Array),
    plain: normalsOf(own.skin),
    edge: rimOf(plain),
  };
  const parts = shapes.scale.length,
    mix = new Float64Array(parts),
    add = (row, w) => {
      if (w) for (let c = 0; c < parts; c++) mix[c] += w * shapes.mix[row][c];
    };
  const old = Math.max(0, (b.age - 20) / 70),
    three = v => [Math.max(0, -v), 1 - Math.abs(v), Math.max(0, v)];
  const natural = NATURAL[0] + (NATURAL[1] - NATURAL[0]) * b.sex,
    grown = b.height / natural - 1;
  for (const [s, ws] of [
    [0, 1 - b.sex],
    [1, b.sex],
  ]) {
    for (const [a, wa] of [
      [0, 1 - old],
      [1, old],
    ])
      three(b.muscle).forEach((wm, m) =>
        three(b.weight).forEach((ww, w) => add(s * 18 + a * 9 + m * 3 + w, ws * wa * wm * ww)),
      );
    add(36 + s * 2 + (grown > 0), ws * 0.6 * Math.min(1, Math.abs(grown) / (grown > 0 ? 0.42 : 0.22))); // the legs change more than the head
  }
  const skin = Float32Array.from(own.skin),
    { half, pair } = packed,
    joints = {};
  for (let c = 0, at = 0; c < parts; c++) {
    const k = mix[c] * shapes.scale[c],
      d = packed.skin;
    for (let h = 0; h < half.length; h++, at += 3) {
      const v = half[h] * 3,
        o = pair[h] * 3,
        x = d[at] * k,
        y = d[at + 1] * k,
        z = d[at + 2] * k;
      skin[v] += x;
      skin[v + 1] += y;
      skin[v + 2] += z;
      if (o !== v) {
        skin[o] -= x;
        skin[o + 1] += y;
        skin[o + 2] += z;
      } // the other side of the body
    }
  }
  smooth(packed.edge, own.skin, skin);
  let low = Infinity,
    high = -Infinity;
  for (let i = 1; i < skin.length; i += 3) {
    low = Math.min(low, skin[i]);
    high = Math.max(high, skin[i]);
  }
  const scale = ((b.height / NATURAL[0]) * TALL) / (high - low),
    normals = normalsOf(skin);
  for (let i = 0; i < skin.length; i++) skin[i] *= scale;
  shapes.bones.forEach((n, i) => {
    const j = rest[n].clone();
    for (let c = 0; c < parts; c++) {
      const d = shapes.joints[c];
      j.x += mix[c] * d[i * 3];
      j.y += mix[c] * d[i * 3 + 1];
      j.z += mix[c] * d[i * 3 + 2];
    }
    joints[n] = j.multiplyScalar(scale);
  });
  // the mannequin's own normals, turned by what the shape changed
  for (let i = 0; i < normals.length; i += 3) {
    const x = own.normals[i] + normals[i] - packed.plain[i],
      y = own.normals[i + 1] + normals[i + 1] - packed.plain[i + 1],
      z = own.normals[i + 2] + normals[i + 2] - packed.plain[i + 2],
      l = Math.hypot(x, y, z) || 1;
    normals[i] = x / l;
    normals[i + 1] = y / l;
    normals[i + 2] = z / l;
  }
  return { skin, normals, joints };
}
/** The points just outside a patch of skin, all round it. */
function rimOf(patch) {
  const f = skinOf.geometry.index.array,
    inside = new Set(patch),
    rim = new Set();
  for (let i = 0; i < f.length; i += 3) {
    const t = [f[i], f[i + 1], f[i + 2]];
    if (t.some(v => inside.has(v))) for (const v of t) if (!inside.has(v)) rim.add(v);
  }
  return [...rim];
}
/** The face has no features of its own on any body: it goes along with the skin around it. */
function smooth(edge, from, to) {
  for (const v of plain) {
    const i = v * 3,
      d = [0, 0, 0];
    let all = 0;
    for (const e of edge) {
      const j = e * 3,
        w = 1 / ((from[i] - from[j]) ** 2 + (from[i + 1] - from[j + 1]) ** 2 + (from[i + 2] - from[j + 2]) ** 2 + 4e-5); // (6 mm)², so that no single point shows
      all += w;
      for (let k = 0; k < 3; k++) d[k] += w * (to[j + k] - from[j + k]);
    }
    for (let k = 0; k < 3; k++) to[i + k] = from[i + k] + d[k] / all;
  }
}
function normalsOf(skin) {
  const out = new Float32Array(skin.length),
    f = skinOf.geometry.index.array;
  for (let i = 0; i < f.length; i += 3) {
    const a = f[i] * 3,
      b = f[i + 1] * 3,
      c = f[i + 2] * 3;
    const ux = skin[b] - skin[a],
      uy = skin[b + 1] - skin[a + 1],
      uz = skin[b + 2] - skin[a + 2],
      vx = skin[c] - skin[a],
      vy = skin[c + 1] - skin[a + 1],
      vz = skin[c + 2] - skin[a + 2];
    const x = uy * vz - uz * vy,
      y = uz * vx - ux * vz,
      z = ux * vy - uy * vx;
    for (const v of [a, b, c]) {
      out[v] += x;
      out[v + 1] += y;
      out[v + 2] += z;
    }
  }
  for (let i = 0; i < out.length; i += 3) {
    const l = Math.hypot(out[i], out[i + 1], out[i + 2]) || 1;
    out[i] /= l;
    out[i + 1] /= l;
    out[i + 2] /= l;
  }
  return out;
}
/** How each bone grows: [across, along, deep]. For a limb, along is its own direction. */
function growth(name, b) {
  const some = (v, k) => 1 + (v - 1) * k,
    all = v => [v, v, v],
    n = name.replace(/_[lr]$/, '').replace(/^(left|right)hand.*/, 'hand');
  const wide = some(b.torso, 0.5),
    arm = some(b.arms, 0.45),
    leg = some(b.legs, 0.25);
  const g = {
    hips: [some(b.torso, 0.4), some(b.torso, 0.8), some(b.torso, 0.4)],
    spine: [wide, b.torso, wide],
    chest: [wide * some(b.shoulders, 0.6), b.torso, wide],
    neck: [some(b.torso, 0.7), Math.min(1, Math.max(0.45, some(b.head, -0.73))), some(b.torso, 0.7)],
    head: all(b.head),
    shoulder: [b.shoulders * some(b.torso, 0.4), some(b.torso, 0.7), wide],
    upperarm: [arm, b.arms, arm],
    forearm: [arm, b.arms, arm],
    hand: all(some(b.arms, 0.4)),
    thigh: [leg, b.legs, leg],
    shin: [leg, b.legs, leg],
    foot: all(some(b.legs, 0.35)),
  }[n];
  return g;
}
const NEXT = { upperarm: 'forearm', forearm: 'hand', thigh: 'shin', shin: 'foot' };
const home = () => rest.head; // the mannequin's own
const made = new Map(); // the last few, by their numbers
/** The skin and the joints at rest for a body. Both are moved together from the mannequin's own, so the weights
 *  and every rotation go on working. */
function shapeOf(body) {
  const key = Object.values(body).join();
  if (made.has(key)) return made.get(key);
  const { skin: from, normals: across, joints: rest } = person(body),
    first = home(),
    stout = 1 + 0.35 * Math.max(0, body.weight) + 0.2 * Math.max(0, body.muscle) + 0.12 * Math.min(0, body.weight),
    tallness = body.height / NATURAL[0];
  const grow = {},
    tall = {},
    wide = {},
    joints = {};
  for (const n of bones) {
    const [x, y, z] = growth(n, body),
      next = NEXT[n.slice(0, -2)];
    if (next) {
      const a = rest[next + n.slice(-2)].clone().sub(rest[n]).normalize(),
        k = y - x;
      grow[n] = [
        x + k * a.x * a.x,
        k * a.x * a.y,
        k * a.x * a.z,
        k * a.x * a.y,
        x + k * a.y * a.y,
        k * a.y * a.z,
        k * a.x * a.z,
        k * a.y * a.z,
        x + k * a.z * a.z,
      ];
    } else grow[n] = [x, 0, 0, 0, y, 0, 0, 0, z];
    tall[n] = new T.Matrix3()
      .set(...grow[n])
      .invert()
      .transpose()
      .toArray(); // for the normals; both are symmetric
    wide[n] = ((x + z) / 2) * tallness * (/head|hand|foot/.test(n) ? 1 : stout);
    const up = base.getObjectByName(n).parent.name,
      d = up in joints ? rest[n].clone().sub(rest[up]) : null;
    joints[n] = d ? d.applyMatrix3(new T.Matrix3().set(...grow[up])).add(joints[up]) : rest[n].clone();
  }
  const g = skinOf.geometry.attributes,
    skin = new Float32Array(from.length),
    normals = new Float32Array(from.length);
  const at = skinOf.skeleton.bones.map(o => ({
    m: grow[o.name],
    t: tall[o.name],
    a: rest[o.name].toArray(),
    b: joints[o.name].toArray(),
    head: o.name === 'head',
  }));
  for (let v = 0, i = 0; i < from.length; v++, i += 3) {
    for (let k = 0; k < 4; k++) {
      const w = g.skinWeight.getComponent(v, k);
      if (!w) continue;
      const { m, t, a, b } = at[g.skinIndex.getComponent(v, k)],
        x = from[i] - a[0],
        y = from[i + 1] - a[1],
        z = from[i + 2] - a[2],
        p = across[i],
        q = across[i + 1],
        r = across[i + 2];
      for (let c = 0; c < 3; c++) {
        skin[i + c] += w * (m[c * 3] * x + m[c * 3 + 1] * y + m[c * 3 + 2] * z + b[c]);
        normals[i + c] += w * (t[c * 3] * p + t[c * 3 + 1] * q + t[c * 3 + 2] * r);
      }
    }
    const l = Math.hypot(normals[i], normals[i + 1], normals[i + 2]) || 1;
    for (let c = 0; c < 3; c++) normals[i + c] /= l;
  }
  // how far the head's skin moved from its joint, for what is drawn on the face
  const face = v3();
  let n = 0;
  for (let v = 0, i = 0; i < from.length; v++, i += 3)
    if (g.skinWeight.getX(v) > 0.99 && at[g.skinIndex.getX(v)].head) {
      n++;
      for (const [k, c] of ['x', 'y', 'z'].entries())
        face[c] += skin[i + k] - joints.head[c] - (g.position.array[i + k] - first[c]) * wide.head;
    }
  face.divideScalar(n);
  const shape = { ...bend(skin, normals, fine.halves), joints, wide, face };
  made.set(key, shape);
  if (made.size > 12) made.delete(made.keys().next().value);
  return shape;
}

// A frame from the limb's direction and the side its joint points to. Every bone rests with no
// rotation, so "frame now x inverse of frame at rest" is the bone's rotation, with no twist left over.
const frame = (axis, pole) => {
  const x = axis.clone().normalize();
  const y = pole.clone().addScaledVector(x, -pole.dot(x));
  if (y.lengthSq() < 1e-8) y.set(x.y, -x.x, 0).lengthSq() < 1e-8 ? y.set(0, 0, 1) : 0;
  y.normalize();
  return new T.Matrix4().makeBasis(x, y, x.clone().cross(y));
};
const turnTo = (a0, p0, a, p) =>
  new T.Quaternion().setFromRotationMatrix(frame(a, p).multiply(frame(a0, p0).transpose()));
const ease = (x, from, to) => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};
const restPole = end => {
  if (end.startsWith('foot')) return v3(0, 0, 1);
  const [a, b, c] = LIMBS[end].map(n => rest[n]),
    line = c.clone().sub(a).normalize(),
    m = b.clone().sub(a);
  return m.addScaledVector(line, -m.dot(line)).normalize();
};
// The axes a person thinks in for each part: bend, turn, tilt.
const axesOf = name => {
  if (!name.startsWith('hand')) return new T.Quaternion();
  const s = sideName(name.at(-1)),
    close = curlAxis(name.at(-1)),
    along = rest[s + 'handmiddle3'].clone().sub(rest[s + 'handmiddle1']);
  along.addScaledVector(close, -along.dot(close)).normalize();
  return new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(close, along, close.clone().cross(along)));
};
// Turning a finger about this axis closes it toward the palm.
const curlAxis = s => {
  const S = sideName(s),
    w = rest['hand_' + s];
  const across = rest[S + 'handindex1'].clone().sub(rest[S + 'handpinky1']);
  const f = rest[S + 'handmiddle1'].clone().sub(w);
  return across
    .addScaledVector(f, -across.dot(f) / f.lengthSq())
    .normalize()
    .multiplyScalar(s === 'l' ? -1 : 1);
};

export class Figure {
  constructor() {
    this.root = new T.Group();
    this.model = T.cloneSkinned(base);
    this.root.add(this.model);
    this.b = {};
    this.model.traverse(o => {
      if (o.isBone) this.b[o.name] = o;
      if (o.isSkinnedMesh) this.mesh = o;
    });
    this.mesh.frustumCulled = false;
    // its own skin and rest joints: a body can change them
    this.mesh.geometry = fine.geometry.clone();
    this.mesh.skeleton.boneInverses = this.mesh.skeleton.boneInverses.map(m => m.clone());
    this.setBody(NORMAL);
    this.at = v3();
    this.turn = 0;
    this.sync();
  }
  sync() {
    this.root.position.copy(this.at);
    this.root.rotation.y = this.turn * RAD;
    this.root.updateMatrixWorld(true);
    this.mesh.skeleton.update();
  }
  /** Changes the proportions and nothing else. */
  setBody(body) {
    this.body = cleanBody(body);
    this.wear(shapeOf(this.body));
  }
  /** Changes the proportions with the lowest point kept at its height: what stands on the floor goes on standing there. */
  resize(body) {
    const y = this.lowest();
    this.setBody(body);
    this.sync();
    this.at.y += y - this.lowest();
    this.sync();
  }
  /** Puts on a shape, or one between two. */
  wear(a, b = a, e = 0) {
    if (a === b && this.shape === a) return;
    this.shape = a === b ? a : null;
    this.wide = b.wide;
    this.face = a.face.clone().lerp(b.face, e);
    const g = this.mesh.geometry.attributes;
    for (const [to, k] of [
      [g.position, 'skin'],
      [g.normal, 'normals'],
    ]) {
      if (a === b) to.array.set(a[k]);
      else {
        const out = to.array,
          from = a[k],
          end = b[k];
        for (let i = 0; i < out.length; i++) out[i] = from[i] + (end[i] - from[i]) * e;
      }
      to.needsUpdate = true;
    }
    const at = Object.fromEntries(bones.map(n => [n, a.joints[n].clone().lerp(b.joints[n], e)]));
    for (const n of bones) {
      const o = this.b[n],
        up = at[o.parent.name];
      o.position.copy(at[n]);
      if (up) o.position.sub(up);
      else o.position.z = 0;
    }
    this.mesh.skeleton.bones.forEach((o, i) =>
      this.mesh.skeleton.boneInverses[i].makeTranslation(at[o.name].clone().negate()),
    );
  }
  /** From a joint to the next one along the limb. */
  length(n) {
    return this.b[n].position.length();
  }
  /** A point of the head, from its joint, as measured on the mannequin. */
  onHead(x, y, z) {
    return this.pos('head').add(
      v3(x, y, z).multiplyScalar(this.wide.head).add(this.face).applyQuaternion(this.quat('head')),
    );
  }
  pos(n) {
    return this.b[n].getWorldPosition(v3());
  }
  quat(n) {
    return this.b[n].getWorldQuaternion(new T.Quaternion());
  }
  setQuat(n, q) {
    // world rotation
    const o = this.b[n];
    o.quaternion.copy(o.parent.getWorldQuaternion(new T.Quaternion()).invert().multiply(q)).normalize();
    o.updateMatrixWorld(true);
  }
  turnBy(n, q) {
    this.setQuat(n, q.clone().multiply(this.quat(n)));
  }

  /** Which way the elbow or knee points, seen from the line between the limb's two ends. */
  pole(end) {
    const [a, b, c] = LIMBS[end],
      A = this.pos(a),
      line = this.pos(c).sub(A).normalize(),
      m = this.pos(b).sub(A);
    const off = m.clone().addScaledVector(line, -m.dot(line));
    return off.length() > 0.02 ? off.normalize() : restPole(end).applyQuaternion(this.quat(a));
  }
  // How far the joints go, in degrees, close to the usual ranges of a person who stretches. A pose may start past them
  // (a ready one, or one kept from before): what is passed on as `own` is what it already had, and only that is let.
  /** How far the thigh or the upper arm is turned about itself, outward, if the joint between points to `pole` with the end at `target`. */
  twist(end, target, pole) {
    const [a, b, c] = LIMBS[end],
      m = end.endsWith('_l') ? 1 : -1,
      A = this.pos(a),
      up = this.length(b),
      low = this.length(c),
      line = target.clone().sub(A),
      d = Math.min((up + low) * 0.999, Math.max(Math.abs(up - low) + (up + low) * 0.18, line.length()));
    line.normalize();
    const p = pole.clone().addScaledVector(line, -pole.dot(line)).normalize(),
      along = (up * up - low * low + d * d) / (2 * d);
    const D = line
        .multiplyScalar(along)
        .addScaledVector(p, Math.sqrt(Math.max(0, up * up - along * along)))
        .normalize(),
      inv = this.b[a].parent.getWorldQuaternion(new T.Quaternion()).invert();
    const front = p.addScaledVector(D, -p.dot(D)).normalize().applyQuaternion(inv);
    D.applyQuaternion(inv);
    let none; // where it points with no turn: for a thigh, as if lifted ahead first and to the side after; for an arm, the shortest way from its rest
    if (end.startsWith('foot')) none = v3(0, D.z, -D.y);
    else {
      const r = rest[b].clone().sub(rest[a]).normalize(),
        q = restPole(end);
      none = q.addScaledVector(r, -q.dot(r)).applyQuaternion(new T.Quaternion().setFromUnitVectors(r, D));
    }
    if (none.lengthSq() < 1e-6) return 0;
    none.normalize();
    return (Math.atan2(none.clone().cross(front).dot(D), none.dot(front)) / RAD) * -m;
  }
  /** The least and the most of it there. A thigh turns out more when it is lifted, and lifted to the side it has no clear zero. */
  twistRange(end, target, own) {
    let [least, most] = [-110, 115];
    if (end.startsWith('foot')) {
      const d = target
          .clone()
          .sub(this.pos(LIMBS[end][0]))
          .normalize()
          .applyQuaternion(this.b.hips.getWorldQuaternion(new T.Quaternion()).invert()),
        aside = 90 * (1 - ease(Math.hypot(d.y, d.z), 0.2, 0.5)),
        lifted = ease(Math.atan2(d.z, -d.y) / RAD, 10, 80);
      least = -45 - aside;
      most = 50 + 50 * lifted + aside;
    }
    return own === undefined ? [least, most] : [Math.min(least, own), Math.max(most, own)];
  }
  /** The nearest place to `target` that the hip or the shoulder lets the whole limb go to: not too far back, nor across the other leg. */
  within(end, target, own) {
    const leg = end.startsWith('foot'),
      m = end.endsWith('_l') ? 1 : -1,
      A = this.pos(LIMBS[end][0]),
      q = this.b[leg ? 'hips' : 'chest'].getWorldQuaternion(new T.Quaternion()),
      d = target.clone().sub(A),
      l = d.length();
    d.applyQuaternion(q.clone().invert()).divideScalar(l || 1);
    const back = Math.max(Math.sin((leg ? 55 : 65) * RAD), own ? own.back : 0),
      across = leg ? Math.max(Math.sin(40 * RAD), own ? own.across : 0) : 1;
    if (own === undefined) return { back: -d.z, across: -d.x * m };
    if (-d.z <= back && -d.x * m <= across) return target;
    for (let i = 0; i < 4; i++) {
      // each bound takes its own part, and the rest makes up the length
      if (-d.z > back) {
        const k = Math.hypot(d.x, d.y) || 1,
          s = Math.sqrt(1 - back * back) / k;
        d.set(d.x * s, d.y * s, -back);
      }
      if (-d.x * m > across) {
        const k = Math.hypot(d.y, d.z) || 1,
          s = Math.sqrt(1 - across * across) / k;
        d.set(-across * m, d.y * s, d.z * s);
      }
    }
    return d.applyQuaternion(q).multiplyScalar(l).add(A);
  }
  /** How far a part is from rest in its own joints: for a foot or a hand, its turn about the limb (outward), then for a foot toes
   *  down and sole inward, for a hand how far it is bent; for the head and the trunk, how far each of their
   *  bones is bent ahead, turned and tilted. */
  strain(part) {
    if (!LIMBS[part]) return PARTS[part].bones.flatMap(n => numbersOf(this.b[n].quaternion).map(a => a / RAD));
    const { t, x, z, l, m } = this.joint(part);
    return part.startsWith('foot') ? [t, x, z * m] : [t, l];
  }
  joint(end) {
    const m = end.endsWith('_l') ? 1 : -1,
      axis = rest[end].clone().sub(rest[LIMBS[end][1]]).normalize(),
      q = this.b[end].quaternion.clone();
    if (q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w);
    const t = 2 * Math.atan2(q.x * axis.x + q.y * axis.y + q.z * axis.z, q.w),
      [x, y, z] = numbersOf(q.multiply(new T.Quaternion().setFromAxisAngle(axis, -t))).map(a => a / RAD);
    return { m, axis, t: wrapped(t / RAD) * -m, x, y, z, l: Math.hypot(x, y, z) };
  }
  /** Brings a part back to what its joints let. A foot that is `flat` on the floor stays so. */
  ease(part, own, flat = false) {
    const was = this.strain(part),
      to = (i, least, most) => Math.min(Math.max(most, own[i]), Math.max(Math.min(least, own[i]), was[i]));
    if (!LIMBS[part]) {
      const [back, ahead, turned, tilted] = part === 'head' ? [-35, 45, 50, 25] : [-20, 45, 45, 22];
      PARTS[part].bones.forEach((n, i) =>
        this.b[n].quaternion.copy(
          turnOf(
            [to(3 * i, back, ahead), to(3 * i + 1, -turned, turned), to(3 * i + 2, -tilted, tilted)].map(a => a * RAD),
          ),
        ),
      );
    } else {
      const foot = part.startsWith('foot'),
        now = foot
          ? [to(0, -35, 35), flat ? was[1] : to(1, -40, 75), to(2, -35, 35)]
          : [to(0, -100, 100), to(1, 0, 85)];
      if (now.every((v, i) => Math.abs(v - was[i]) < 0.01)) return;
      const { m, axis, x, y, z } = this.joint(part),
        k = now[1] / (was[1] || 1),
        swing = foot ? [now[1], -(now[1] * axis.x + now[2] * m * axis.z) / axis.y, now[2] * m] : [x * k, y * k, z * k];
      this.b[part].quaternion
        .copy(turnOf(swing.map(a => a * RAD)))
        .multiply(new T.Quaternion().setFromAxisAngle(axis, now[0] * RAD * -m))
        .normalize();
    }
    this.root.updateMatrixWorld(true);
  }
  /** Put a hand or a foot at `target`; the joint between keeps pointing to `pole`. */
  reach(end, target, pole, endQuat) {
    const [a, b, c] = LIMBS[end],
      A = this.pos(a);
    const up = this.length(b),
      low = this.length(c);
    const line = target.clone().sub(A),
      full = up + low;
    const d = Math.min(full * 0.999, Math.max(Math.abs(up - low) + full * 0.18, line.length()));
    line.normalize();
    const p = pole.clone().addScaledVector(line, -pole.dot(line));
    if (p.lengthSq() < 1e-6) p.copy(restPole(end).applyQuaternion(this.quat(a))).addScaledVector(line, -p.dot(line));
    p.normalize();
    const along = (up * up - low * low + d * d) / (2 * d),
      out = Math.sqrt(Math.max(0, up * up - along * along));
    const elbow = line.clone().multiplyScalar(along).addScaledVector(p, out),
      tip = line.clone().multiplyScalar(d);
    const p0 = restPole(end);
    this.setQuat(a, turnTo(rest[b].clone().sub(rest[a]), p0, elbow, p));
    this.setQuat(b, turnTo(rest[c].clone().sub(rest[b]), p0, tip.clone().sub(elbow), p));
    if (endQuat) this.setQuat(c, endQuat);
  }
  /** Bend, turn and tilt of a part, in degrees. */
  angles(part) {
    return this.startAngles(part).sum;
  }
  startAngles(part) {
    const s = part.endsWith('_r') ? -1 : 1,
      sum = [0, 0, 0],
      each = [];
    for (const n of PARTS[part].bones) {
      const k = axesOf(n),
        q = k.clone().invert().multiply(this.b[n].quaternion).multiply(k),
        e = new T.Euler().setFromQuaternion(q, 'YXZ');
      each.push({ n, k, e });
      sum[0] += e.x / RAD;
      sum[1] += (e.y / RAD) * s;
      sum[2] += (e.z / RAD) * s;
    }
    return { sum, each };
  }
  /** One of them goes to `value`. `from` is what startAngles gave when the slider was taken: angles
   *  read back from a rotation are ambiguous near 90 degrees, so they are read once per gesture. */
  setAngle(part, i, value, from) {
    const s = part.endsWith('_r') ? -1 : 1,
      delta = (value - from.sum[i]) / from.each.length;
    for (const { n, k, e } of from.each) {
      const now = e.clone();
      now['xyz'[i]] += delta * RAD * (i ? s : 1);
      this.b[n].quaternion.copy(k.clone().multiply(new T.Quaternion().setFromEuler(now)).multiply(k.clone().invert()));
    }
    this.sync();
  }
  straighten(part) {
    for (const n of PARTS[part].bones) this.b[n].quaternion.identity();
    this.sync();
  }
  /** Gives a hand one of HANDS, or five fingers of its own. */
  fingers(s, shape) {
    this.setFingers(
      s,
      FINGERS.map((_, i) => fingerTurns(s, i, (HANDS[shape] || shape)[i])),
    );
  }
  setFingers(s, turns) {
    turns.forEach((t, i) => t.forEach((q, k) => this.b[`${sideName(s)}hand${FINGERS[i]}${k + 1}`].quaternion.copy(q)));
    this.sync();
  }
  /** The ends of the fingers and their middle joints. */
  tips(s) {
    return FINGERS.flatMap(n => {
      const [a, b] = [2, 3].map(k => this.pos(`${sideName(s)}hand${n}${k}`));
      return [a, b.addScaledVector(b.clone().sub(a), 0.9)];
    });
  }
  /** The other hand takes this one's fingers. */
  copyHand(s) {
    this.takeHand(s === 'l' ? 'r' : 'l', this, s);
    this.sync();
  }
  /** A hand takes the fingers of hand `s` of someone, mirrored if it is the other side. */
  takeHand(to, from, s) {
    const m = to === s ? 1 : -1;
    for (const n of FINGERS)
      for (const k of [1, 2, 3]) {
        const q = from.b[`${sideName(s)}hand${n}${k}`].quaternion;
        this.b[`${sideName(to)}hand${n}${k}`].quaternion.set(q.x, q.y * m, q.z * m, q.w);
      }
  }
  /** Whether a hand is as one of HANDS makes it, to a degree. */
  isHand(s, shape) {
    return HANDS[shape].every((d, i) =>
      fingerTurns(s, i, d).every(
        (q, k) => q.angleTo(this.b[`${sideName(s)}hand${FINGERS[i]}${k + 1}`].quaternion) < RAD,
      ),
    );
  }
  /** How closed a finger is, from 0 to 1. For the thumb, 0 is out to its side and 1 is folded. */
  curl(s, i) {
    const [now, end] = i ? [bends(this, s, i), full(i)] : this.thumb(s);
    return Math.min(1, Math.max(0, share(now, end, i ? SUM : end)));
  }
  /** Closes a finger to `v`; it goes to lie beside the others, and what else it leans to a side stays. The thumb swings from one end to the other, so it does not
   *  stay across the palm when it opens, and it makes way for the fingers that close. */
  setCurl(s, i, v) {
    const [thumb, folded] = this.thumb(s),
      c = share(thumb, folded);
    if (!i) return this.setThumb(s, toward(thumb, folded, v, c));
    const h = closeAxis(s, i),
      was = bends(this, s, i),
      at = share(was, full(i), SUM),
      to = toward(was, full(i), v, at);
    to?.forEach((a, k) =>
      this.b[`${sideName(s)}hand${FINGERS[i]}${k + 1}`].quaternion
        .multiply(new T.Quaternion().setFromAxisAngle(h, (a - was[k]) * RAD))
        .normalize(),
    );
    if (to) this.lean(s, i, beside(i, v) - beside(i, at));
    if (c < 0.7) return this.sync(); // only a folded thumb is in the way
    // from one fold to the other, with what the thumb has of its own turned along: that comes back the same when the finger does
    const next = this.thumb(s)[1],
      [a, b] = [folded, next].map(e => e.map(x => x / Math.sqrt(dot(e, e)))),
      own = thumb.map((x, k) => x - c * folded[k]),
      g = dot(own, b) / (1 + dot(a, b));
    this.setThumb(
      s,
      own.map((x, k) => x - g * (a[k] + b[k]) + c * next[k]),
    );
  }
  /** The thumb's three turns as nine numbers, and those of its folded end, both from its open end; then that end.
   *  Folded, it lies on the palm, or before the fingers that are closed. */
  thumb(s) {
    const [out, palm, fist] = [[0, 0, 0, 26], [18, 38, 35, -28, 28, -30], HANDS.fist[0]].map(d =>
        fingerTurns(s, 0, d).flatMap(numbersOf),
      ),
      k = Math.max(...[1, 2, 3].map(i => this.curl(s, i)));
    const now = [1, 2, 3].flatMap(n => numbersOf(this.b[`${sideName(s)}handthumb${n}`].quaternion));
    return [now.map((x, n) => x - out[n]), palm.map((x, n) => x + (fist[n] - x) * k - out[n]), out];
  }
  setThumb(s, to) {
    if (to) {
      const out = this.thumb(s)[2];
      this.setFingers(s, [[0, 3, 6].map(k => turnOf([0, 1, 2].map(n => to[k + n] + out[k + n])))]);
    }
  }
  /** Leans a finger to the thumb's side by some degrees. */
  lean(s, i, deg) {
    this.b[`${sideName(s)}hand${FINGERS[i]}1`].quaternion
      .premultiply(new T.Quaternion().setFromAxisAngle(leanAxis(s, i), deg * RAD))
      .normalize();
  }
  /** The fingers that are up, with how far each leans to the thumb's side now and at most. Fewer than four open like a
   *  fan about their middle, and wider. */
  fan(s) {
    const up = [1, 2, 3, 4].filter(i => this.curl(s, i) < UP),
      g = up.map(i => HANDS.spread[i][3]);
    if (up.length < 2) return null;
    const some = up.length < 4,
      mid = some ? g.reduce((a, b) => a + b) / g.length : 0,
      more = some ? Math.min(2.2, 32 / (g[0] - g.at(-1))) : 1;
    return { up, now: up.map(i => leanOf(this, s, i)), full: g.map(x => (x - mid) * more) };
  }
  /** How far apart the fingers are, from 0 to 1; nothing with fewer than two up. */
  spread(s) {
    const f = this.fan(s);
    return f && Math.min(1, Math.max(0, share(f.now, f.full)));
  }
  setSpread(s, v) {
    const f = this.fan(s),
      to = f && toward(f.now, f.full, v, share(f.now, f.full));
    if (!to) return;
    f.up.forEach((i, n) => this.lean(s, i, to[n] - f.now[n]));
    this.sync();
  }
  /** Lowest point of the skin. */
  lowest() {
    let y = Infinity;
    const v = v3(),
      n = skinOf.geometry.attributes.position.count;
    for (let i = 0; i < n; i += 3) y = Math.min(y, this.mesh.localToWorld(this.mesh.getVertexPosition(i, v)).y);
    return y;
  }
  ground() {
    this.at.y -= this.lowest();
    this.sync();
  }
  mirror() {
    const q = {};
    for (const n of bones) q[n] = this.b[n].quaternion.clone();
    const other = n =>
      n.startsWith('left')
        ? 'right' + n.slice(4)
        : n.startsWith('right')
          ? 'left' + n.slice(5)
          : n.replace(/_([lr])$/, (_, s) => (s === 'l' ? '_r' : '_l'));
    for (const n of bones) {
      const m = q[other(n)];
      this.b[n].quaternion.set(m.x, -m.y, -m.z, m.w);
    }
    this.sync();
  }
  save() {
    const r = x => Math.round(x * 1e4) / 1e4,
      q = {};
    for (const n of bones) {
      const o = this.b[n].quaternion;
      if (Math.abs(o.w) < 0.99999) q[n] = o.toArray().map(r);
    }
    const own = Object.keys(NORMAL).some(k => this.body[k] !== NORMAL[k]); // the mannequin's own body goes without saying
    return { at: this.at.toArray().map(r), turn: r(this.turn), q, ...(own && { body: this.body }) };
  }
  restore(s) {
    this.setBody(s.body);
    this.at.fromArray(s.at);
    this.turn = s.turn;
    for (const n of bones)
      s.q[n] ? this.b[n].quaternion.fromArray(s.q[n]).normalize() : this.b[n].quaternion.identity();
    this.sync();
  }
  /** Points on the skin, for framing. */
  skin(step = 23) {
    const out = [],
      n = skinOf.geometry.attributes.position.count;
    for (let i = 0; i < n; i += step) out.push(this.mesh.localToWorld(this.mesh.getVertexPosition(i, v3())));
    return out;
  }
}
const thumbAxis = s => {
  const S = sideName(s),
    f = rest[S + 'handthumb3']
      .clone()
      .sub(rest[S + 'handthumb1'])
      .normalize();
  const palm = rest[S + 'handmiddle1']
    .clone()
    .sub(rest['hand_' + s])
    .normalize();
  return f.cross(palm).normalize();
};
const fingerLine = (s, i) =>
  rest[`${sideName(s)}hand${FINGERS[i]}3`]
    .clone()
    .sub(rest[`${sideName(s)}hand${FINGERS[i]}1`])
    .normalize();
const palmOut = s =>
  curlAxis(s)
    .cross(rest[sideName(s) + 'handmiddle1'].clone().sub(rest['hand_' + s]))
    .normalize();
// Each finger closes straight along itself: about one axis for all four, the outer ones would stick out of a fist.
const closeAxis = (s, i) => (i ? fingerLine(s, i).cross(palmOut(s)).normalize() : thumbAxis(s));
// Degrees per finger: its three joints closing, then how far it leans to the thumb's side, then, for the thumb, how
// far it comes before the palm and how far it rolls. Thumb, index, middle, ring, pinky.
// A finger all the way closed, and how far each then leans, so that they lie side by side.
const CLOSED = [
  [78, 85, 40, -6],
  [72, 94, 52, -1],
  [72, 94, 52, 8],
  [72, 94, 52, 16],
];
const UP = 0.545; // a finger closed less than this is up; it lies between two steps of a slider
export const HANDS = {
  open: [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ],
  relaxed: [
    [8, 8, 8],
    [18, 18, 10],
    [22, 22, 12],
    [26, 24, 14],
    [30, 26, 16],
  ],
  spread: [
    [0, 0, 0, 18],
    [0, 0, 0, 12],
    [0, 0, 0, 1],
    [0, 0, 0, -10],
    [0, 0, 0, -20],
  ],
  fist: [[17, 43, 43, -4, 29, -37], ...CLOSED],
  point: [[14, 42, 45, -12, 33, -32], [0, 0, 0], ...CLOSED.slice(1)],
  peace: [[8, 48, 45, -28, 42, -22], [0, 0, 0, 12], [0, 0, 0, -9], ...CLOSED.slice(2)],
  thumb: [[0, -5, -12, 26], ...CLOSED],
  okay: [
    [1, 36, 3, 3, 38],
    [45, 50, 25],
    [15, 12, 8, 0],
    [6, 8, 5, -5],
    [0, 4, 2, -12],
  ],
  horns: [[12, 42, 46, -16, 36, -28], [0, 0, 0, 6], CLOSED[1], CLOSED[2], [0, 0, 0, -10]],
  gun: [[0, -5, -10, 22], [0, 0, 0], ...CLOSED.slice(1)],
  hold: [
    [0, 14, 14, 0, 48],
    [38, 42, 25],
    [40, 44, 25],
    [42, 44, 25],
    [44, 44, 25],
  ],
  claw: [
    [0, 25, 35, 15, 20],
    [5, 60, 45, 12],
    [5, 62, 45, 2],
    [5, 62, 45, -9],
    [5, 60, 45, -18],
  ],
};
const SUM = [1, 1, 1],
  full = i => CLOSED[i - 1].slice(0, 3); // the joints of a finger are measured together
const beside = (i, v) => CLOSED[i - 1][3] * Math.max(0, (v - UP) / (1 - UP)); // it only leans to the others once it is not up any more
// A finger's numbers go between all zero and `full`: how far along they are, and the same numbers taken to `v`.
const dot = (a, b) => a.reduce((sum, x, k) => sum + x * b[k], 0),
  share = (now, full, by = full) => dot(now, by) / dot(full, by);
const toward = (now, full, v, c) => {
  if ((c <= 0 && v <= 0) || (c >= 1 && v >= 1)) return null;
  return now.map((x, k) => (v > c ? x + ((full[k] - x) * (v - c)) / (1 - c) : (x * v) / c));
};
const numbersOf = q => {
  const a = 2 * Math.acos(Math.min(1, Math.abs(q.w))),
    l = Math.hypot(q.x, q.y, q.z) || 1,
    k = (a / l) * (q.w < 0 ? -1 : 1);
  return [q.x * k, q.y * k, q.z * k];
};
const turnOf = n => {
  const v = v3(...n),
    a = v.length();
  return new T.Quaternion().setFromAxisAngle(a ? v.divideScalar(a) : v3(1, 0, 0), a);
};
const leanAxis = (s, i) =>
  fingerLine(s, i)
    .cross(rest[sideName(s) + 'handindex1'].clone().sub(rest[sideName(s) + 'handpinky1']))
    .normalize();
/** How far a finger leans to the thumb's side, in degrees, whatever it is closed. */
function leanOf(f, s, i) {
  const l = leanAxis(s, i),
    a = closeAxis(s, i),
    b = a.clone().applyQuaternion(f.b[`${sideName(s)}hand${FINGERS[i]}1`].quaternion);
  for (const v of [a, b]) v.addScaledVector(l, -v.dot(l));
  return Math.atan2(a.clone().cross(b).dot(l), a.dot(b)) / RAD;
}
/** The three bones of a finger, from its degrees. */
function fingerTurns(s, i, [a, b, c, lean = 0, before = 0, roll = 0]) {
  const along = fingerLine(s, i),
    close = closeAxis(s, i),
    about = (axis, deg) => new T.Quaternion().setFromAxisAngle(axis.normalize(), deg * RAD);
  const first = about(close.clone(), a);
  if (lean) first.premultiply(about(leanAxis(s, i), lean));
  if (before) first.premultiply(about(along.clone().cross(palmOut(s)), before));
  if (roll) first.multiply(about(along.clone(), s === 'l' ? roll : -roll)); // the only axis that is not a cross product: it mirrors the other way
  return [first, about(close.clone(), b), about(close.clone(), c)];
}
/** How far each joint of a finger is closed, in degrees, whatever it leans. */
function bends(f, s, i) {
  const h = closeAxis(s, i);
  return [1, 2, 3].map(k => {
    const q = f.b[`${sideName(s)}hand${FINGERS[i]}${k}`].quaternion;
    return wrapped((2 * Math.atan2(q.x * h.x + q.y * h.y + q.z * h.z, q.w)) / RAD);
  });
}
const wrapped = a => ((((a + 180) % 360) + 360) % 360) - 180;
/** A left hand held up before the camera, for its picture: `tilt` 0 has the fingers up, 90 has them to a side. */
export function showHand(f, tilt = 0, back = 0) {
  const h = curlAxis('l').normalize(),
    along = rest.lefthandmiddle1.clone().sub(rest.hand_l).normalize(),
    palm = h.clone().cross(along),
    basis = (x, y, z) => new T.Matrix4().makeBasis(x, y, z),
    a = tilt * RAD,
    b = back * RAD;
  const up = v3(Math.sin(a), Math.cos(a), 0),
    out = v3(Math.sin(b) * Math.cos(a), -Math.sin(b) * Math.sin(a), Math.cos(b));
  f.setQuat(
    'hand_l',
    new T.Quaternion().setFromRotationMatrix(
      basis(up.clone().cross(out), up, out).multiply(basis(along.clone().cross(palm), along, palm).transpose()),
    ),
  );
  f.sync();
}
export const PARTS = {
  head: { bones: ['neck', 'head'] },
  torso: { bones: ['spine', 'chest'] },
  hips: { bones: ['hips'] },
  hand_l: { bones: ['hand_l'] },
  hand_r: { bones: ['hand_r'] },
  foot_l: { bones: ['foot_l'] },
  foot_r: { bones: ['foot_r'] },
};
