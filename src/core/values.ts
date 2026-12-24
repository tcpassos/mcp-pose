export type Fields = Readonly<Record<string, unknown>>;
export const isRecord = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The width and height of a picture, in pixels. */
export type Size = readonly [width: number, height: number];
export const SIDE_MIN = 64;
export const SIDE_MAX = 4096;

export function readSize(value: unknown): Size | undefined {
  const good = (n: unknown): n is number => Number.isInteger(n) && Number(n) >= SIDE_MIN && Number(n) <= SIDE_MAX;
  return Array.isArray(value) && value.length === 2 && good(value[0]) && good(value[1])
    ? [value[0], value[1]]
    : undefined;
}
