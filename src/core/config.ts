import { readPose, type SavedPose } from './pose.js';
import { readPoints, type Points } from './points.js';
import { isRecord, readSize, SIDE_MAX, SIDE_MIN, type Fields, type Size } from './values.js';

/** The key the config travels under, in `_meta`, in the structured content and in the tool's JSON text. */
export const CONFIG_KEY = 'mcp-pose';

export const GUIDES = ['line', 'mesh', 'openpose'] as const;
export type GuideName = (typeof GUIDES)[number];

export interface ToolCall {
  readonly name: string;
  readonly arguments: Readonly<Record<string, unknown>>;
}

/** A picture as MCP writes it: its type, and the file in base64. */
export interface Picture {
  readonly mimeType: string;
  readonly data: string;
}

/** What the server tells the page: see `schema/config.schema.json`. */
export interface PoseConfig {
  readonly saveTool: ToolCall;
  readonly saveUrl?: string;
  /** The picture sizes offered. With one, there is nothing to choose. */
  readonly sizes: readonly Size[];
  readonly guides: readonly GuideName[];
  readonly pose?: SavedPose;
  readonly points?: Points;
  readonly poseResource?: string;
  readonly shapesResource?: string;
  readonly image?: Picture;
  readonly imageTool?: ToolCall;
  /** What the page says in the chat for the user once the pose is saved. Empty: nothing. */
  readonly message?: string;
  readonly locale?: string;
  /** A line of the server's own under the measures of the body. */
  readonly bodyNote?: string;
}

const SIZES: readonly Size[] = [
  [896, 1152],
  [1024, 1024],
  [1152, 896],
];

function text(from: Fields, name: string): string | undefined {
  const value = from[name];
  if (value === undefined) return undefined;
  if (typeof value !== 'string') throw new Error(`${name} must be text`);
  return value;
}

function tool(from: Fields, name: string): ToolCall | undefined {
  const value = from[name];
  if (value === undefined) return undefined;
  if (!isRecord(value) || typeof value['name'] !== 'string' || !value['name']) throw new Error(`${name} needs a name`);
  const args = value['arguments'] ?? {};
  if (!isRecord(args)) throw new Error(`the arguments of ${name} must be an object`);
  return { name: value['name'], arguments: args };
}

function webAddress(from: Fields, name: string): string | undefined {
  const value = text(from, name);
  if (value !== undefined && !/^https?:\/\/[^/]/i.test(value)) throw new Error(`${name} must be an https or http URL`);
  return value;
}

/** Reads a config, or says what is wrong with it. */
export function readConfig(value: unknown): PoseConfig {
  if (!isRecord(value)) throw new Error('the config must be an object');
  if (value['version'] !== 1) throw new Error('this page reads version 1 of the config');
  const saveTool = tool(value, 'saveTool');
  if (!saveTool) throw new Error('saveTool is missing');

  const sizes = value['sizes'] === undefined ? SIZES : list(value['sizes'], 'sizes').map(readSize);
  if (!sizes.length || !sizes.every(size => size !== undefined))
    throw new Error(`sizes must be pairs of whole numbers from ${SIDE_MIN} to ${SIDE_MAX}`);

  const guides = value['guides'] === undefined ? [...GUIDES] : list(value['guides'], 'guides');
  const known = guides.filter((name): name is GuideName => (GUIDES as readonly unknown[]).includes(name));
  if (!known.length || known.length !== guides.length) throw new Error(`guides must be some of ${GUIDES.join(', ')}`);

  const pose = value['pose'] === undefined ? undefined : readPose(value['pose']);
  if (value['pose'] !== undefined && !pose) throw new Error('pose is not a pose saved by this page');

  const image = value['image'];
  if (image !== undefined && !isPicture(image)) throw new Error('image needs mimeType and data');

  const optional = {
    saveUrl: webAddress(value, 'saveUrl'),
    pose,
    points: value['points'] === undefined ? undefined : readPoints(value['points']),
    poseResource: text(value, 'poseResource'),
    shapesResource: text(value, 'shapesResource'),
    image,
    imageTool: tool(value, 'imageTool'),
    message: text(value, 'message'),
    locale: text(value, 'locale'),
    bodyNote: text(value, 'bodyNote'),
  };
  const given = Object.fromEntries(Object.entries(optional).filter(([, field]) => field !== undefined));
  return { saveTool, sizes: sizes as readonly Size[], guides: [...new Set(known)], ...given };
}

function list(value: unknown, name: string): readonly unknown[] {
  if (!Array.isArray(value)) throw new Error(`${name} must be a list`);
  return value;
}

export function isPicture(value: unknown): value is Picture {
  return (
    isRecord(value) &&
    typeof value['data'] === 'string' &&
    typeof value['mimeType'] === 'string' &&
    /^image\/(png|jpeg|webp)$/.test(value['mimeType']) &&
    /^[\w+/=\s-]*$/.test(value['data'])
  );
}
