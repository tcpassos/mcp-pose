import { isRecord } from './values.js';
import { PEOPLE_MAX, triple } from './pose.js';

export type Point = readonly [x: number, y: number, z: number];

/** The joints a person can be described by. The first group is needed; the others make the pose closer. */
export const NEEDED = ['shoulder_l', 'shoulder_r', 'hip_l', 'hip_r'] as const;
const OTHERS = ['nose', 'ear', 'elbow', 'wrist', 'knee', 'ankle', 'toes'];
export const JOINTS: readonly string[] = [
  ...NEEDED,
  ...OTHERS.flatMap(name => (name === 'nose' ? [name] : [`${name}_l`, `${name}_r`])),
];
/** A hand: the wrist, then thumb, index, middle, ring and little finger, each from its base to its tip. */
export const HAND_POINTS = 21;
export type Side = 'l' | 'r';
export interface Person {
  readonly joints: Readonly<Record<string, Point>>;
  readonly hands: Readonly<Partial<Record<Side, readonly Point[]>>>;
}

/**
 * People found in a picture, as 3D points seen from its camera: metres, x to the right of
 * the picture, y up, z toward the viewer, so that what is in the picture has z below zero.
 */
export interface Points {
  /** The camera's focal length in pixels of the picture. Left out: the picture's diagonal. */
  readonly focal?: number;
  readonly people: readonly Person[];
}

export function readPoints(value: unknown): Points {
  if (!isRecord(value)) throw new Error('points must be an object');
  const { focal, people } = value;
  if (focal !== undefined && !(typeof focal === 'number' && focal > 0 && Number.isFinite(focal)))
    throw new Error('the focal of points must be a number of pixels');
  if (!Array.isArray(people) || !people.length || people.length > PEOPLE_MAX)
    throw new Error(`points needs people, ${PEOPLE_MAX} at most`);
  return { ...(focal !== undefined && { focal }), people: people.map(readPerson) };
}

function readPerson(value: unknown): Person {
  if (!isRecord(value)) throw new Error('a person of points must be an object');
  const seen = (point: unknown): point is Point => triple(point) && point[2] < 0;
  const joints: Record<string, Point> = {};
  for (const name of JOINTS) {
    const point = value[name];
    if (point === undefined || point === null) continue;
    if (!seen(point)) throw new Error(`${name} must be [x, y, z] in front of the camera (z below zero)`);
    joints[name] = point;
  }
  const missing = NEEDED.filter(name => !joints[name]);
  if (missing.length) throw new Error(`a person of points needs ${missing.join(', ')}`);
  const hands: Partial<Record<Side, readonly Point[]>> = {};
  for (const side of ['l', 'r'] as const) {
    const hand = value[`hand_${side}`];
    if (hand === undefined || hand === null) continue;
    if (!Array.isArray(hand) || hand.length !== HAND_POINTS || !hand.every(triple))
      throw new Error(`hand_${side} must be ${HAND_POINTS} points`);
    hands[side] = hand as Point[];
  }
  return { joints, hands };
}
