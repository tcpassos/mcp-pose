import { afterEach, describe, expect, it, vi } from 'vitest';
import { readConfig } from '../../src/core/config.js';
import { readPose } from '../../src/core/pose.js';
import presets from '../../src/data/poses.json';
import { configIn, readContext, type ToolResult } from '../../src/host/host.js';
import { NotSent, store } from '../../src/host/save.js';

const saved = {
  pose: readPose({ version: 1, ...presets.stand })!,
  guides: { line: { mimeType: 'image/png', data: 'AAAA' } },
};
const config = (more = {}) =>
  readConfig({ version: 1, saveTool: { name: 'save_pose', arguments: { id: 'p1' } }, ...more });
const text = (value: string, isError = false): ToolResult => ({ content: [{ type: 'text', text: value }], isError });
const chat = (answer: ToolResult | Error) => ({
  callTool: vi.fn(async () => {
    if (answer instanceof Error) throw answer;
    return answer;
  }),
});
afterEach(() => vi.unstubAllGlobals());

describe('saving by the tool', () => {
  it('sends the pose and the guides with the arguments of the server', async () => {
    const host = chat(text('{"message":"Kept."}'));
    expect(await store(host, config(), saved)).toBe('Kept.');
    expect(host.callTool).toHaveBeenCalledWith({ name: 'save_pose', arguments: { id: 'p1', ...saved } });
  });
  it('tells what the server refused', async () => {
    await expect(store(chat(text('{"error":"No room."}')), config(), saved)).rejects.toThrow('No room.');
    await expect(store(chat(text('It broke.', true)), config(), saved)).rejects.toThrow('It broke.');
  });
  it('tells a chat that does not call tools apart', async () => {
    await expect(store(chat(new Error('no')), config(), saved)).rejects.toBeInstanceOf(NotSent);
  });
});

describe('saving by the address', () => {
  const to = config({ saveUrl: 'https://example.com/p1' });
  const answers = (body: string, status = 200) =>
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(body, { status })),
    );

  it('does not call the tool once the server was reached', async () => {
    const host = chat(text('{}'));
    answers('{"message":"Kept."}');
    expect(await store(host, to, saved)).toBe('Kept.');
    answers('');
    expect(await store(host, to, saved)).toBe('');
    answers('{"error":"No room."}', 507);
    await expect(store(host, to, saved)).rejects.toThrow('No room.');
    answers('oops', 500);
    await expect(store(host, to, saved)).rejects.toThrow('HTTP 500');
    expect(host.callTool).not.toHaveBeenCalled();
  });
  it('calls the tool when it cannot be reached', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.reject(new TypeError('blocked'))),
    );
    expect(await store(chat(text('{"message":"By the tool."}')), to, saved)).toBe('By the tool.');
  });
});

it('finds the config wherever the chat let it through', () => {
  const given = { version: 1 };
  expect(configIn({ _meta: { 'mcp-pose': given } }, 'mcp-pose')).toBe(given);
  expect(configIn({ structuredContent: { 'mcp-pose': given } }, 'mcp-pose')).toBe(given);
  expect(configIn(text('{"mcp-pose":{"version":1}}'), 'mcp-pose')).toEqual(given);
  expect(configIn(text('hello'), 'mcp-pose')).toBeUndefined();
});

it('reads only what it knows of the chat', () => {
  expect(readContext(null)).toEqual({});
  expect(readContext({ theme: 'pink', displayMode: 'x', containerDimensions: { maxHeight: 500 } })).toEqual({
    maxHeight: 500,
  });
});
