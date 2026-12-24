// People found in a picture, put on the mannequin: their joints as 3D points seen by the picture's camera
// (see core/points.ts) become a pose, and the camera is set so that each joint falls where it is in the picture.
import * as T from './three.js';
import { aim, fit, FOV } from './camera.js';
import { Figure, FINGERS, HANDS, LIMBS, sideName } from './figure.js';

const DEG = 180 / Math.PI;
const v3 = (...a) => new T.Vector3(...a);
const between = (a, b) => a.clone().add(b).multiplyScalar(0.5);

/** The turn that takes one frame to another. */
const turn = (from, to) => new T.Quaternion().setFromRotationMatrix(to.multiply(from.transpose()));
/** A frame with x along `x`, and y as near to `up` as it can be. */
function upright(x, up) {
  x = x.clone().normalize();
  const z = x.clone().cross(up).normalize();
  return new T.Matrix4().makeBasis(x, z.clone().cross(x), z);
}
/** A frame with x along `x`, and z as near to `ahead` as it can be. */
function facing(x, ahead) {
  x = x.clone().normalize();
  const y = ahead.clone().cross(x).normalize();
  return new T.Matrix4().makeBasis(x, y, x.clone().cross(y));
}
/** A frame with z along `z`, and y as near to `up` as it can be. */
function pointing(z, up) {
  z = z.clone().normalize();
  const x = up.clone().cross(z).normalize();
  return new T.Matrix4().makeBasis(x, z.clone().cross(x), z);
}

let rest; // the mannequin with no pose, to measure turns from

/** The mannequin in the pose of a person. Its own lengths stay, so only directions are taken from the points. */
function figureFrom(person) {
  rest ||= new Figure();
  const f = new Figure();
  const joints = Object.fromEntries(Object.entries(person.joints).map(([name, p]) => [name, v3(...p)]));
  trunk(f, joints);
  if (joints.nose && joints.ear_l && joints.ear_r) head(f, joints);
  for (const s of ['l', 'r']) {
    limb(f, `foot_${s}`, joints[`hip_${s}`], joints[`knee_${s}`], joints[`ankle_${s}`]);
    if (joints[`ankle_${s}`] && joints[`knee_${s}`] && joints[`toes_${s}`]) foot(f, s, joints);
    limb(f, `hand_${s}`, joints[`shoulder_${s}`], joints[`elbow_${s}`], joints[`wrist_${s}`]);
    if (person.hands[s])
      hand(
        f,
        s,
        person.hands[s].map(p => v3(...p)),
      );
  }
  f.sync();
  return f;
}

/** The hips and the shoulders each keep their own turn, and the spine goes half way. */
function trunk(f, j) {
  const up = between(j.shoulder_l, j.shoulder_r).sub(between(j.hip_l, j.hip_r));
  const at = n => rest.pos(n);
  const up0 = between(at('upperarm_l'), at('upperarm_r')).sub(between(at('thigh_l'), at('thigh_r')));
  const hips = turn(upright(at('thigh_l').sub(at('thigh_r')), up0), upright(j.hip_l.clone().sub(j.hip_r), up));
  const chest = turn(
    upright(at('upperarm_l').sub(at('upperarm_r')), up0),
    upright(j.shoulder_l.clone().sub(j.shoulder_r), up),
  );
  f.setQuat('hips', hips);
  f.setQuat('spine', hips.clone().slerp(chest, 0.5));
  f.setQuat('chest', chest);
}

/** The head by the ears and the nose. */
function head(f, j) {
  const frame = (l, r, nose) => facing(l.clone().sub(r), nose.clone().sub(between(l, r)));
  const was = frame(rest.onHead(0.075, 0.04, 0), rest.onHead(-0.075, 0.04, 0), rest.onHead(0, 0.02, 0.12));
  const q = turn(was, frame(j.ear_l, j.ear_r, j.nose));
  f.setQuat('neck', f.quat('chest').slerp(q, 0.5));
  f.setQuat('head', q);
}

function limb(f, end, a, b, c) {
  if (!a || !b) return;
  const [first, second, last] = LIMBS[end];
  const upper = b.clone().sub(a).normalize();
  const lower = c ? c.clone().sub(b).normalize() : upper;
  const from = f.pos(first);
  const middle = from.clone().addScaledVector(upper, f.length(second));
  const tip = middle.clone().addScaledVector(lower, f.length(last));
  const line = tip.clone().sub(from).normalize();
  const side = middle.sub(from);
  side.addScaledVector(line, -side.dot(line));
  f.reach(end, tip, side.length() > 0.02 ? side : f.pole(end)); // a straight limb has no bend to read
}

/** The foot by its toes. */
function foot(f, s, j) {
  const ankle = j[`ankle_${s}`];
  const shin = j[`knee_${s}`].clone().sub(ankle);
  const shin0 = rest.pos(`shin_${s}`).sub(rest.pos(`foot_${s}`));
  f.setQuat(`foot_${s}`, turn(pointing(v3(0, -0.25, 1), shin0), pointing(j[`toes_${s}`].clone().sub(ankle), shin)));
}

function hand(f, s, p) {
  const bone = `${sideName(s)}hand`;
  const at = n => rest.pos(n);
  f.setQuat(
    `hand_${s}`,
    turn(
      upright(at(`${bone}index1`).sub(at(`${bone}pinky1`)), at(`${bone}middle1`).sub(at(`hand_${s}`))),
      upright(p[5].clone().sub(p[17]), p[9].clone().sub(p[0])),
    ),
  );
  // each finger closes about the line of the knuckles
  const palm = p[9].clone().sub(p[0]);
  const hinge = p[17]
    .clone()
    .sub(p[5])
    .multiplyScalar(s === 'l' ? 1 : -1)
    .normalize();
  const flat = v => v.clone().addScaledVector(hinge, -v.dot(hinge));
  const bends = FINGERS.slice(1).map((_, i) => {
    const [a, b, c, d] = p.slice(5 + i * 4, 9 + i * 4);
    const parts = [palm, b.clone().sub(a), c.clone().sub(b), d.clone().sub(c)].map(flat);
    return [0, 1, 2].map(k => {
      const [from, to] = [parts[k], parts[k + 1]];
      return Math.min(95, Math.max(0, Math.atan2(from.clone().cross(to).dot(hinge), from.dot(to)) * DEG));
    });
  });
  // the thumb is near the base of the middle finger when it is folded
  const reach = p[4].distanceTo(p[9]) / (p[9].distanceTo(p[0]) || 1);
  const thumb = HANDS[reach > 0.75 ? 'open' : reach > 0.5 ? 'relaxed' : 'fist'][0];
  f.fingers(s, [thumb, ...bends]);
}

const SEEN = {
  upperarm: 'shoulder',
  forearm: 'elbow',
  hand: 'wrist',
  thigh: 'hip',
  shin: 'knee',
  foot: 'ankle',
};

/** Without the joint before it, one of these did not pose its limb, so it does not place the camera either. */
const BY = { wrist: 'elbow', ankle: 'knee' };

/** The people of a picture of `W` by `H` pixels, and the camera that sees them as it does. */
export function sceneFrom(points, W, H) {
  const middle = person => between(v3(...person.joints.hip_l), v3(...person.joints.hip_r));
  const figs = points.people.map(figureFrom);
  // `at` is the floor below the hips of someone who stands: turned or bent, the hips are beside it
  const hips = f => between(f.pos('thigh_l'), f.pos('thigh_r'));
  figs.forEach((f, i) => {
    f.at.add(middle(points.people[i])).sub(middle(points.people[0])).sub(hips(f)).add(hips(figs[0]));
    f.sync();
  });
  const floor = Math.min(...figs.map(f => f.lowest()));
  for (const f of figs) {
    f.at.y -= floor;
    f.sync();
  }
  return { figs, camera: cameraFor(figs, points, W, H) };
}

function cameraFor(figs, points, W, H) {
  const focal = points.focal ?? Math.hypot(W, H);
  const marks = figs.flatMap((f, i) =>
    ['l', 'r'].flatMap(s =>
      Object.entries(SEEN).flatMap(([bone, joint]) => {
        const { joints } = points.people[i];
        const p = joints[`${joint}_${s}`];
        const posed = !(joint in BY) || joints[`${BY[joint]}_${s}`];
        return p && posed
          ? [{ f, bone: `${bone}_${s}`, x: W / 2 - (focal * p[0]) / p[2], y: H / 2 + (focal * p[1]) / p[2] }]
          : [];
      }),
    ),
  );
  const lens = new T.PerspectiveCamera();
  const centre = list => ['x', 'y'].map(k => list.reduce((sum, p) => sum + p[k], 0) / list.length);
  const spread = (list, [x, y]) => Math.sqrt(list.reduce((sum, p) => sum + (p.x - x) ** 2 + (p.y - y) ** 2, 0));
  const to = centre(marks);
  const wide = spread(marks, to);
  // The camera faces as the picture's did. Each round brings the size and the place of the joints nearer.
  const camera = fit(figs, { az: 0, el: 0 }, W, H);
  for (let round = 0; round < 40; round++) {
    aim(lens, camera, W, H);
    const now = marks.map(({ f, bone }) => {
      const q = f.pos(bone).project(lens);
      return { x: ((q.x + 1) / 2) * W, y: ((1 - q.y) / 2) * H };
    });
    const at = centre(now);
    const metre = (2 * Math.tan(FOV / 2 / DEG) * camera.dist) / H;
    camera.dist = Math.min(40, Math.max(0.5, (camera.dist * spread(now, at)) / wide));
    camera.target[0] -= (to[0] - at[0]) * metre;
    camera.target[1] += (to[1] - at[1]) * metre;
  }
  return camera;
}
