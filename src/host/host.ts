import type { Picture, ToolCall } from '../core/config.js';
import { isRecord } from '../core/values.js';
import { RpcChannel } from './rpc.js';

/** How long a resource may take, in milliseconds. */
const READ_LIMIT = 30_000;

/** The MCP Apps protocol version this page speaks. */
const PROTOCOL_VERSION = '2026-01-26';

export type DisplayMode = 'inline' | 'fullscreen' | 'pip';
export type Theme = 'light' | 'dark';

/** A content block of a tool result, as far as the page reads it. */
export interface ContentBlock {
  readonly type: string;
  readonly text?: string;
  readonly data?: string;
  readonly mimeType?: string;
}

export interface ToolResult {
  readonly content?: readonly ContentBlock[];
  readonly structuredContent?: Readonly<Record<string, unknown>>;
  readonly isError?: boolean;
  readonly _meta?: Readonly<Record<string, unknown>>;
}

/** What the chat program says about itself. A change to it only carries what changed. */
export interface Context {
  readonly theme?: Theme;
  readonly locale?: string;
  readonly displayMode?: DisplayMode;
  readonly availableDisplayModes?: readonly DisplayMode[];
  /** The most height it gives the page, in pixels. */
  readonly maxHeight?: number;
}

const MODES: readonly DisplayMode[] = ['inline', 'fullscreen', 'pip'];
const asMode = (value: unknown): DisplayMode | undefined => MODES.find(mode => mode === value);

export function readContext(value: unknown): Context {
  if (!isRecord(value)) return {};
  const mode = asMode(value['displayMode']);
  const modes = value['availableDisplayModes'];
  const box = value['containerDimensions'];
  const height = isRecord(box) ? (box['height'] ?? box['maxHeight']) : undefined;
  return {
    ...((value['theme'] === 'light' || value['theme'] === 'dark') && { theme: value['theme'] }),
    ...(typeof value['locale'] === 'string' && { locale: value['locale'] }),
    ...(mode && { displayMode: mode }),
    ...(Array.isArray(modes) && { availableDisplayModes: modes.flatMap(m => asMode(m) ?? []) }),
    ...(typeof height === 'number' && height > 0 && { maxHeight: height }),
  };
}

/**
 * The chat program that shows the page, as an MCP App. The messages are the ones of the
 * MCP Apps specification, written out here in a few lines rather than taken from the SDK.
 */
export class ChatHost {
  private readonly rpc: RpcChannel;
  private capabilities: Readonly<Record<string, unknown>> = {};
  context: Context = {};

  constructor(
    private readonly app: { name: string; version: string },
    peer: Window = window.parent,
    listenOn: Window = window,
  ) {
    this.rpc = new RpcChannel(peer, listenOn);
  }

  async connect(): Promise<Context> {
    const answer = await this.rpc.request('ui/initialize', {
      protocolVersion: PROTOCOL_VERSION,
      appInfo: this.app,
      appCapabilities: { availableDisplayModes: ['inline', 'fullscreen'] },
    });
    if (isRecord(answer)) {
      if (isRecord(answer['hostCapabilities'])) this.capabilities = answer['hostCapabilities'];
      this.context = { ...readContext(answer['hostContext']), ...this.context };
    }
    this.rpc.notify('ui/notifications/initialized');
    return this.context;
  }

  /** The result of the tool that opened the page. */
  onToolResult(listener: (result: ToolResult) => void): void {
    this.rpc.on('ui/notifications/tool-result', params => listener(params as ToolResult));
  }

  /** The tool that opened the page was stopped: no result will come. */
  onToolCancelled(listener: () => void): void {
    this.rpc.on('ui/notifications/tool-cancelled', listener);
  }

  /** Called with the whole context each time some of it changes. */
  onContext(listener: (context: Context) => void): void {
    this.rpc.on('ui/notifications/host-context-changed', params => {
      this.context = { ...this.context, ...readContext(params) };
      listener(this.context);
    });
  }

  /** Calls a tool of the server that owns the page. */
  async callTool({ name, arguments: args }: ToolCall): Promise<ToolResult> {
    return ((await this.rpc.request('tools/call', { name, arguments: args })) ?? {}) as ToolResult;
  }

  /** The text of a resource of the server, or nothing where the chat program does not let a page read one. */
  async readResource(uri: string): Promise<string | undefined> {
    if (!('serverResources' in this.capabilities)) return undefined;
    const answer = await this.rpc.request('resources/read', { uri }, READ_LIMIT);
    const contents = isRecord(answer) ? answer['contents'] : undefined;
    const first: unknown = Array.isArray(contents) ? contents[0] : undefined;
    return isRecord(first) && typeof first['text'] === 'string' ? first['text'] : undefined;
  }

  /** Writes in the chat for the user. False when the chat program cannot, or the user said no. */
  async say(text: string): Promise<boolean> {
    if (!('message' in this.capabilities)) return false;
    try {
      const params = { role: 'user', content: [{ type: 'text', text }] };
      const answer = await this.rpc.request('ui/message', params);
      return !(isRecord(answer) && answer['isError']);
    } catch {
      return false;
    }
  }

  async setDisplayMode(mode: DisplayMode): Promise<DisplayMode> {
    const answer = await this.rpc.request('ui/request-display-mode', { mode });
    const set = (isRecord(answer) && asMode(answer['mode'])) || 'inline';
    this.context = { ...this.context, displayMode: set };
    return set;
  }

  notifySize(width: number, height: number): void {
    this.rpc.notify('ui/notifications/size-changed', { width, height });
  }
}

/**
 * What a tool answered: its structured content over its JSON text blocks, the first over the others. Both are
 * read because a server library may wrap the text of a tool in a structured content of its own. Throws the
 * text of a failure.
 */
export function payload(result: ToolResult): Record<string, unknown> {
  const texts = (result.content ?? []).flatMap(block => (block.type === 'text' && block.text ? [block.text] : []));
  if (result.isError) throw new Error(texts[0] ?? '');
  const said: Record<string, unknown> = {};
  for (const text of texts.reverse()) {
    try {
      const parsed: unknown = JSON.parse(text);
      if (isRecord(parsed)) Object.assign(said, parsed);
    } catch {
      /* not JSON */
    }
  }
  return Object.assign(said, result.structuredContent);
}

/** What the server put for the page in a tool result, wherever the chat program let it through. */
export function configIn(result: ToolResult, key: string): unknown {
  return result._meta?.[key] ?? payload(result)[key];
}

/** The first picture in a tool result. */
export function pictureIn(result: ToolResult): Picture | undefined {
  const block = result.content?.find(b => b.type === 'image' && b.data && b.mimeType);
  return block && { mimeType: block.mimeType!, data: block.data! };
}
