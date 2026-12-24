import type { Picture, PoseConfig } from '../core/config.js';
import type { SavedPose } from '../core/pose.js';
import { isRecord } from '../core/values.js';
import { payload, type ChatHost } from './host.js';

export interface Saved {
  readonly pose: SavedPose;
  readonly guides: Readonly<Record<string, Picture>>;
}

/** The chat program did not let the page call the save tool. */
export class NotSent extends Error {}

/**
 * Hands the pose and its guides to the server, and answers with what it says. With a `saveUrl`
 * they go straight there; the save tool is called when that request cannot be made at all.
 */
export async function store(host: Pick<ChatHost, 'callTool'>, config: PoseConfig, saved: Saved): Promise<string> {
  const { name, arguments: own } = config.saveTool;
  const answer = (config.saveUrl && (await post(config.saveUrl, saved))) || (await callTool());
  const error = answer['error'] ?? false;
  if (error !== false) throw new Error(String(error));
  return typeof answer['message'] === 'string' ? answer['message'] : '';

  async function callTool(): Promise<Record<string, unknown>> {
    const result = await host.callTool({ name, arguments: { ...own, ...saved } }).catch((error: unknown) => {
      throw new NotSent(error instanceof Error ? error.message : String(error));
    });
    return payload(result);
  }
}

async function post(url: string, saved: Saved): Promise<Record<string, unknown> | undefined> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(saved),
    });
  } catch {
    return undefined; // not reached: the chat program frames the page away from that host, or it is down
  }
  const answer = (await response.json().catch(() => ({}))) as unknown;
  const said = isRecord(answer) ? answer : {};
  return response.ok ? said : { error: said['error'] || `HTTP ${response.status}` };
}
