// The pictures of a pose: the guides that an image model follows, and the small ones of the page.
import * as T from './three.js';
import { aim, viewDir } from './camera.js';
import { FINGERS, sideName } from './figure.js';

const v3 = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
const COLOURS = [
  [0.42, 0.78, 0.8],
  [0.8, 0.32, 0.8],
];
const skinned = () =>
  `#include <common>\n#include <skinning_pars_vertex>\nvarying vec3 N;varying float d;void main(){\n#include <skinbase_vertex>\n#include <beginnormal_vertex>\n#include <skinnormal_vertex>\n#include <begin_vertex>\n#include <skinning_vertex>\nN=normalize(normalMatrix*objectNormal);vec4 e=modelViewMatrix*vec4(transformed,1.);d=length(e.xyz);gl_Position=projectionMatrix*e;}`;
const SOFT = [
  [0.56, 0.73, 0.74],
  [0.77, 0.59, 0.77],
]; // as the people are in the page
let R;
const paints = {}; // one material per style and person, kept so its shader is built once
const paint = (style, i) =>
  (paints[style + i] ??=
    style === 'line'
      ? new T.ShaderMaterial({
          uniforms: { id: { value: (i + 1) / 4 }, n: { value: 0 }, f: { value: 1 } },
          vertexShader: skinned(),
          fragmentShader:
            'varying vec3 N;varying float d;uniform float id,n,f;void main(){gl_FragColor=vec4(normalize(N).z,(d-n)/(f-n)*.8+.1,id,1.);}',
        })
      : style === 'portrait'
        ? new T.MeshPhongMaterial({
            color: new T.Color(...SOFT[i]),
            shininess: 26,
            specular: new T.Color(0.12, 0.12, 0.12),
          })
        : new T.MeshPhongMaterial({
            color: new T.Color(...COLOURS[i]),
            shininess: 40,
            specular: new T.Color(0.22, 0.22, 0.22),
          }));
/** The picture of a pose for `style`: a guide (line, mesh or openpose), or a thumb or a portrait for the page itself. */
export function guide(figs, camera, W, H, style, scale = 1) {
  const w = Math.round(W * scale),
    h = Math.round(H * scale);
  if (R?.getContext().isContextLost()) {
    R.dispose();
    R = undefined;
  }
  if (!R) {
    R = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    R.setPixelRatio(1);
    R.outputColorSpace = T.LinearSRGBColorSpace;
  }
  R.setSize(w, h, false);
  const cam = aim(new T.PerspectiveCamera(), camera, W, H),
    out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const x = out.getContext('2d', { willReadFrequently: style === 'line' });
  if (style === 'openpose') {
    skeletons(x, figs, cam, w, h);
    return out;
  }
  const S = new T.Scene(),
    was = figs.map(f => [f.root.parent, f.mesh.material]);
  let near = Infinity,
    far = 0;
  if (style === 'line')
    for (const f of figs)
      for (const p of f.skin(7)) {
        const d = p.distanceTo(cam.position);
        near = Math.min(near, d);
        far = Math.max(far, d);
      }
  figs.forEach((f, i) => {
    S.add(f.root);
    const m = (f.mesh.material = paint(style, f.tone ?? i)); // tone: whose colour, where it is not the order
    if (style === 'line') {
      m.uniforms.n.value = near;
      m.uniforms.f.value = far;
    }
  });
  if (style !== 'thumb' && style !== 'portrait') S.background = new T.Color(0x000000); // a thumb has no ground
  S.add(new T.AmbientLight(0xffffff, 0.25 * Math.PI));
  for (const [i, a, e] of [
    [0.65, 35, 35],
    [0.13, -50, 10],
  ]) {
    const l = new T.DirectionalLight(0xffffff, i * Math.PI);
    l.position.copy(viewDir({ az: camera.az + a, el: camera.el + e }));
    S.add(l);
  }
  R.render(S, cam);
  const lost = R.getContext().isContextLost();
  x.drawImage(R.domElement, 0, 0);
  figs.forEach((f, i) => {
    f.mesh.material = was[i][1];
    was[i][0]?.add(f.root);
  });
  if (lost) throw new Error('the 3D view of the guides was lost');
  if (style === 'line') outline(x, w, h);
  return out;
}
function outline(x, W, H) {
  const D = x.getImageData(0, 0, W, H).data,
    o = x.createImageData(W, H),
    P = new Uint32Array(o.data.buffer).fill(0xffffffff);
  const steps = [
    [1, 0],
    [0, 1],
    [1, 1],
    [1, -1],
  ];
  for (let Y = 1; Y < H - 1; Y++)
    for (let X = 1; X < W - 1; X++) {
      const i = (Y * W + X) * 4 + 1;
      for (const [a, b] of steps) {
        const j = (b * W + a) * 4;
        if (Math.abs(D[i + j + 1] - D[i - j + 1]) > 30 || Math.abs(D[i + j] + D[i - j] - 2 * D[i]) > 9) {
          P[Y * W + X] = 0xff000000;
          break;
        }
      }
    }
  x.putImageData(o, 0, 0);
}
const LC = [
  [255, 0, 0],
  [255, 85, 0],
  [255, 170, 0],
  [255, 255, 0],
  [170, 255, 0],
  [85, 255, 0],
  [0, 255, 0],
  [0, 255, 85],
  [0, 255, 170],
  [0, 255, 255],
  [0, 170, 255],
  [0, 85, 255],
  [0, 0, 255],
  [85, 0, 255],
  [170, 0, 255],
  [255, 0, 255],
  [255, 0, 170],
  [255, 0, 85],
];
const LS = [
  [1, 2],
  [1, 5],
  [2, 3],
  [3, 4],
  [5, 6],
  [6, 7],
  [1, 8],
  [8, 9],
  [9, 10],
  [1, 11],
  [11, 12],
  [12, 13],
  [1, 0],
  [0, 14],
  [14, 16],
  [0, 15],
  [15, 17],
];
function skeletons(x, figs, C, W, H) {
  x.fillStyle = '#000';
  x.fillRect(0, 0, W, H);
  const m = Math.min(W, H),
    sw = Math.max(1.5, m / 220),
    thin = Math.max(0.8, m / 450);
  const pr = v => {
    const q = v.clone().project(C);
    return [((q.x + 1) / 2) * W, ((1 - q.y) / 2) * H];
  };
  [...figs]
    .sort((a, b) => b.pos('hips').distanceTo(C.position) - a.pos('hips').distanceTo(C.position))
    .forEach(f => {
      const w = n => f.pos(n),
        hq = f.quat('head'),
        hp = w('head'),
        at = (a, b, c) => f.onHead(a, b, c);
      const toC = C.position.clone().sub(hp).normalize(),
        fz = v3(0, 0, 1).applyQuaternion(hq).dot(toC),
        side = v3(1, 0, 0).applyQuaternion(hq).dot(toC);
      const see = {
        nose: fz > -0.25,
        le: (fz > -0.1 || (side > 0.3 && fz > -0.4)) && side >= -0.6,
        re: (fz > -0.1 || (side < -0.3 && fz > -0.4)) && side <= 0.6,
        lear: side > -0.35,
        rear: side < 0.35,
      };
      const P = [
        see.nose && at(0, 0.02, 0.12),
        w('upperarm_l').add(w('upperarm_r')).multiplyScalar(0.5),
        w('upperarm_r'),
        w('forearm_r'),
        w('hand_r'),
        w('upperarm_l'),
        w('forearm_l'),
        w('hand_l'),
        w('thigh_r'),
        w('shin_r'),
        w('foot_r'),
        w('thigh_l'),
        w('shin_l'),
        w('foot_l'),
        see.re && at(-0.033, 0.052, 0.1),
        see.le && at(0.033, 0.052, 0.1),
        see.rear && at(-0.075, 0.04, 0),
        see.lear && at(0.075, 0.04, 0),
      ].map(v => v && pr(v));
      LS.forEach(([a, c], i) => {
        if (!P[a] || !P[c]) return;
        const [ax, ay] = P[a],
          [cx, cy] = P[c];
        x.fillStyle = `rgb(${LC[i].map(v => Math.round(v * 0.6))})`;
        x.beginPath();
        x.ellipse(
          (ax + cx) / 2,
          (ay + cy) / 2,
          Math.hypot(ax - cx, ay - cy) / 2,
          sw,
          Math.atan2(cy - ay, cx - ax),
          0,
          7,
        );
        x.fill();
      });
      P.forEach((p, i) => {
        if (p) {
          x.fillStyle = `rgb(${LC[i]})`;
          x.beginPath();
          x.arc(p[0], p[1], sw, 0, 7);
          x.fill();
        }
      });
      for (const s of ['l', 'r'])
        FINGERS.forEach((n, fi) => {
          const v = [1, 2, 3].map(k => w(`${sideName(s)}hand${n}${k}`));
          v.push(v[2].clone().addScaledVector(v[2].clone().sub(v[1]), 0.9));
          let q = pr(w('hand_' + s));
          v.map(pr).forEach((p, k) => {
            x.strokeStyle = `hsl(${((fi * 4 + k) / 20) * 360},100%,50%)`;
            x.lineWidth = thin;
            x.beginPath();
            x.moveTo(...q);
            x.lineTo(...p);
            x.stroke();
            q = p;
            x.fillStyle = '#00f';
            x.beginPath();
            x.arc(p[0], p[1], thin * 1.25, 0, 7);
            x.fill();
          });
        });
    });
}
