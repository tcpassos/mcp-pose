import { isRecord, readSize, type Size } from './values.js';

type Triple = readonly [number, number, number];
export type Turn = readonly [number, number, number, number];

/** Where the picture is taken from: round `target`, `az` degrees to its left and `el` above, `dist` metres away. */
export interface Camera {
  readonly az: number;
  readonly el: number;
  readonly dist: number;
  readonly target: Triple;
}

export interface SavedFigure {
  /** Where the person stands, in metres, and the way they face, in degrees. */
  readonly at: Triple;
  readonly turn: number;
  /** The turn of each bone from rest, as a quaternion. A bone that is not here is at rest. */
  readonly q: Readonly<Record<string, Turn>>;
  /** The measures of the body. Left out, or one of them left out: the mannequin's own. */
  readonly body?: Readonly<Record<string, number>>;
}

export interface SavedPose {
  readonly version: 1;
  readonly size: Size;
  readonly camera: Camera;
  readonly figures: readonly SavedFigure[];
}

export const PEOPLE_MAX = 2;
const NEAR = 0.1;
const FAR = 50;

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const numbers = (value: unknown, count: number): value is number[] =>
  Array.isArray(value) && value.length === count && value.every(finite);
export const triple = (value: unknown): value is Triple => numbers(value, 3);

/** A pose as this page saves it, or nothing when `value` is anything else. */
export function readPose(value: unknown): SavedPose | undefined {
  if (!isRecord(value) || value['version'] !== 1) return undefined;
  const size = readSize(value['size']);
  const camera = readCamera(value['camera']);
  const people = value['figures'];
  if (!size || !camera || !Array.isArray(people) || !people.length || people.length > PEOPLE_MAX) return undefined;
  const figures = people.map(readFigure);
  if (!figures.every(figure => figure !== undefined)) return undefined;
  return { version: 1, size, camera, figures };
}

function readCamera(value: unknown): Camera | undefined {
  if (!isRecord(value)) return undefined;
  const { az, el, dist, target } = value;
  if (!finite(az) || !finite(el) || !finite(dist) || dist < NEAR || dist > FAR || !triple(target)) return undefined;
  return { az, el, dist, target };
}

function readFigure(value: unknown): SavedFigure | undefined {
  if (!isRecord(value)) return undefined;
  const { at, turn, q, body } = value;
  if (!triple(at) || !finite(turn) || !isRecord(q)) return undefined;
  const isTurn = (t: unknown) => numbers(t, 4) && Math.hypot(...t) > 0.5;
  if (!Object.values(q).every(isTurn)) return undefined;
  if (body !== undefined && !(isRecord(body) && Object.values(body).every(finite))) return undefined;
  return {
    at,
    turn,
    q: q as Record<string, Turn>,
    ...(body !== undefined && { body: body as Record<string, number> }),
  };
}
