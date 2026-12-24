import { describe, expect, it } from 'vitest';
import { readConfig } from '../../src/core/config.js';
import { Draft, draftKey, type Store } from '../../src/core/drafts.js';
import type { SavedPose } from '../../src/core/pose.js';

const pose = (turn: number): SavedPose => ({
  version: 1,
  size: [896, 1152],
  camera: { az: 0, el: 0, dist: 3, target: [0, 1, 0] },
  figures: [{ at: [0, 0, 0], turn, q: {} }],
});
function memory(): Store & { all: Map<string, string> } {
  const all = new Map<string, string>();
  return {
    all,
    getItem: key => all.get(key) ?? null,
    setItem: (key, value) => void all.set(key, value),
    removeItem: key => void all.delete(key),
  };
}
const key = (args: object, more = {}) =>
  draftKey(readConfig({ version: 1, saveTool: { name: 'save', arguments: args }, ...more }));

describe('the name of a draft', () => {
  it('is none without arguments, and tells ids and sizes apart', () => {
    expect(key({})).toBeUndefined();
    expect(key({ id: 1 })).not.toBe(key({ id: 2 }));
    expect(key({ id: 1 })).not.toBe(key({ id: 1 }, { sizes: [[512, 512]] }));
    expect(key({ a: 1, b: 2 })).toBe(key({ b: 2, a: 1 }));
  });
});

describe('a draft', () => {
  it('comes back while the server gives the same', () => {
    const store = memory();
    new Draft('k', undefined, store).write(pose(5));
    expect(new Draft('k', undefined, store).read()).toEqual(pose(5));
    expect(new Draft('other', undefined, store).read()).toBeUndefined();
  });
  it('gives way to a pose saved from elsewhere', () => {
    const store = memory();
    new Draft('k', pose(1), store).write(pose(5));
    expect(new Draft('k', pose(2), store).read()).toBeUndefined();
  });
  it('is gone once saved, and what is done after that comes back over the saved pose', () => {
    const store = memory();
    const draft = new Draft('k', undefined, store);
    draft.write(pose(5));
    draft.saved(pose(5));
    expect(new Draft('k', pose(5), store).read()).toBeUndefined();
    draft.write(pose(6));
    const { version, size, camera, figures } = pose(5);
    expect(new Draft('k', { figures, camera, size, version }, store).read()).toEqual(pose(6));
  });
  it('is one of 20 at most', () => {
    const store = memory();
    for (let i = 0; i < 25; i++) new Draft(`k${i}`, undefined, store).write(pose(i));
    expect(store.all.size).toBe(21);
    expect(new Draft('k4', undefined, store).read()).toBeUndefined();
    expect(new Draft('k5', undefined, store).read()).toEqual(pose(5));
  });
  it('is nothing without a name or with a broken store', () => {
    const store = memory();
    new Draft(undefined, undefined, store).write(pose(1));
    expect(store.all.size).toBe(0);
    store.all.set('mcp-pose-draft:k', '{');
    expect(new Draft('k', undefined, store).read()).toBeUndefined();
  });
});
