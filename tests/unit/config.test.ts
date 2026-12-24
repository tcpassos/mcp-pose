import { describe, expect, it } from 'vitest';
import { readConfig } from '../../src/core/config.js';
import { readPose } from '../../src/core/pose.js';
import presets from '../../src/data/poses.json';

const least = { version: 1, saveTool: { name: 'save_pose' } };
const person = { shoulder_l: [0.2, 0.4, -3], shoulder_r: [-0.2, 0.4, -3], hip_l: [0.1, 0, -3], hip_r: [-0.1, 0, -3] };

describe('the config', () => {
  it('fills in what is left out', () => {
    const config = readConfig(least);
    expect(config.saveTool).toEqual({ name: 'save_pose', arguments: {} });
    expect(config.sizes).toHaveLength(3);
    expect(config.guides).toEqual(['line', 'mesh', 'openpose']);
    expect('pose' in config).toBe(false);
  });

  it('keeps what is given', () => {
    const config = readConfig({
      ...least,
      sizes: [[832, 1216]],
      guides: ['mesh', 'mesh'],
      message: '',
      points: { people: [person] },
    });
    expect(config.sizes).toEqual([[832, 1216]]);
    expect(config.guides).toEqual(['mesh']);
    expect(config.message).toBe('');
    expect(config.points?.people[0]?.joints['hip_l']).toEqual([0.1, 0, -3]);
  });

  it.each([
    [undefined],
    [{ ...least, version: 2 }],
    [{ version: 1 }],
    [{ ...least, saveTool: { name: '' } }],
    [{ ...least, saveTool: { name: 'a', arguments: [] } }],
    [{ ...least, saveUrl: 'javascript:alert(1)' }],
    [{ ...least, sizes: [] }],
    [{ ...least, sizes: [[1, 2]] }],
    [{ ...least, guides: ['depth'] }],
    [{ ...least, pose: {} }],
    [{ ...least, image: { mimeType: 'image/svg+xml', data: 'AAAA' } }],
    [{ ...least, image: { mimeType: 'image/png', data: '"><script>' } }],
    [{ ...least, points: { people: [] } }],
    [{ ...least, points: { people: [{ ...person, hip_l: undefined }] } }],
    [{ ...least, points: { people: [{ ...person, nose: [0, 0, 1] }] } }],
    [{ ...least, points: { people: [{ ...person, hand_l: [[0, 0, -1]] }] } }],
    [{ ...least, message: 3 }],
  ])('says what is wrong with %j', value => {
    expect(() => readConfig(value)).toThrow();
  });
});

describe('a saved pose', () => {
  it.each(Object.entries(presets))('reads the ready pose %s', (_, pose) => {
    expect(readPose({ version: 1, ...pose })?.figures).toHaveLength(pose.figures.length);
  });

  it('is nothing when it is something else', () => {
    const pose = { version: 1, ...presets.stand };
    expect(readPose(null)).toBeUndefined();
    expect(readPose({ ...pose, version: 2 })).toBeUndefined();
    expect(readPose({ ...pose, figures: [] })).toBeUndefined();
    expect(readPose({ ...pose, camera: { ...pose.camera, dist: 0 } })).toBeUndefined();
    expect(readPose({ ...pose, figures: [{ ...pose.figures[0], q: { head: [0, 0, 0, 0] } }] })).toBeUndefined();
  });
});
