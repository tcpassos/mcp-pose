/** JSON-RPC 2.0 over `postMessage`, between the page and the window that frames it. */

interface Pending {
  resolve(value: unknown): void;
  reject(error: Error): void;
}

type NotificationHandler = (params: Record<string, unknown>) => void;

export class RpcChannel {
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();
  private readonly handlers = new Map<string, NotificationHandler[]>();

  constructor(
    private readonly peer: Window,
    listenOn: Window,
  ) {
    listenOn.addEventListener('message', (event: MessageEvent) => {
      if (event.source !== this.peer) return; // only the framing window speaks here
      this.receive(event.data);
    });
  }

  /** With a `limit`, in milliseconds, a request that is not answered by then has failed. */
  request(method: string, params: Record<string, unknown>, limit?: number): Promise<unknown> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      if (limit) setTimeout(() => this.pending.delete(id) && reject(new Error(`${method} was not answered`)), limit);
      this.pending.set(id, { resolve, reject });
      this.peer.postMessage({ jsonrpc: '2.0', id, method, params }, '*');
    });
  }

  notify(method: string, params: Record<string, unknown> = {}): void {
    this.peer.postMessage({ jsonrpc: '2.0', method, params }, '*');
  }

  on(method: string, handler: NotificationHandler): void {
    this.handlers.set(method, [...(this.handlers.get(method) ?? []), handler]);
  }

  private receive(message: unknown): void {
    if (typeof message !== 'object' || message === null) return;
    const msg = message as {
      jsonrpc?: unknown;
      id?: unknown;
      method?: unknown;
      params?: unknown;
      result?: unknown;
      error?: { message?: unknown };
    };
    if (msg.jsonrpc !== '2.0') return;
    if (typeof msg.method === 'string') {
      if (msg.id !== undefined) {
        // A request from the host. Only `ping` is expected; an empty answer serves.
        this.peer.postMessage({ jsonrpc: '2.0', id: msg.id, result: {} }, '*');
        return;
      }
      const params = typeof msg.params === 'object' && msg.params !== null ? msg.params : {};
      for (const handler of this.handlers.get(msg.method) ?? []) handler(params as Record<string, unknown>);
      return;
    }
    if (typeof msg.id !== 'number') return;
    const waiter = this.pending.get(msg.id);
    if (!waiter) return;
    this.pending.delete(msg.id);
    if (msg.error) {
      const text = typeof msg.error.message === 'string' ? msg.error.message : 'request failed';
      waiter.reject(new Error(text));
    } else {
      waiter.resolve(msg.result);
    }
  }
}
