// The picture's camera: round a target, at an angle and a distance, always level.
import * as T from './three.js';

const RAD = Math.PI / 180;
export const FOV = 30;
export const viewDir = c =>
  new T.Vector3(
    Math.sin(c.az * RAD) * Math.cos(c.el * RAD),
    Math.sin(c.el * RAD),
    Math.cos(c.az * RAD) * Math.cos(c.el * RAD),
  );
export function aim(cam, c, W, H) {
  cam.fov = FOV;
  cam.aspect = W / H;
  cam.near = 0.05;
  cam.far = 60;
  cam.position.fromArray(c.target).addScaledVector(viewDir(c), c.dist);
  cam.up.set(0, 1, 0);
  cam.lookAt(...c.target);
  cam.updateMatrixWorld(true);
  cam.updateProjectionMatrix();
  return cam;
}
/** The nearest camera, at the same angle, that keeps everyone inside `fill` of the frame. */
export function fit(figs, c, W, H, fill = 0.8) {
  const pts = figs.flatMap(f => f.skin()),
    box = new T.Box3().setFromPoints(pts),
    cam = new T.PerspectiveCamera();
  const out = { ...c, target: box.getCenter(new T.Vector3()).toArray(), dist: 1 };
  for (let turn = 0; turn < 3; turn++) {
    out.dist = 1;
    for (; out.dist < 40; out.dist *= 1.02) {
      aim(cam, out, W, H);
      if (
        pts.every(p => {
          const q = p.clone().project(cam);
          return Math.abs(q.x) < fill && Math.abs(q.y) < fill && q.z < 1;
        })
      )
        break;
    }
    // centre what is seen, not only the box
    let x0 = 9,
      x1 = -9,
      y0 = 9,
      y1 = -9;
    for (const p of pts) {
      const q = p.clone().project(cam);
      x0 = Math.min(x0, q.x);
      x1 = Math.max(x1, q.x);
      y0 = Math.min(y0, q.y);
      y1 = Math.max(y1, q.y);
    }
    const half = Math.tan((FOV / 2) * RAD) * out.dist,
      e = cam.matrixWorld.elements;
    const dx = (((x0 + x1) / 2) * half * W) / H,
      dy = ((y0 + y1) / 2) * half;
    out.target = out.target.map((t, i) => t + e[i] * dx + e[4 + i] * dy);
  }
  const r = x => Math.round(x * 1e4) / 1e4;
  return { ...out, target: out.target.map(r), dist: r(out.dist) };
}
